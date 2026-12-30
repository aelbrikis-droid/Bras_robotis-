"use strict";
/* ============================================================================
   PILOTAGE DU BRAS EN TEMPS RÉEL
   Trois façons de travailler, avec les mêmes commandes :
     - serveur Python (serveur/main.py) : carte Arduino ou bras virtuel, caméra ;
     - USB direct : la page parle à la carte sans serveur (Chrome / Edge) ;
     - simulation locale : aucun matériel, tout est calculé dans la page.
   Angles en degrés, longueurs en mm. xm = vertical, ym = horizontal, zm = latéral (droite).
   Ce fichier est chargé avant le script principal, dont il utilise state, mgd3DDL, scene…
   ============================================================================ */
const PROTOTYPE = { L1: 250, L2: 230, L3: 0, a: 70, h0: 46 };   // cotes de la CAO du bras réalisé, sans pince : le bout du bras est B
const CLE_PROTOTYPE = "eguard_prototype";
const VMAX = [60, 60, 90, 40], AMAX = [150, 150, 300, 200], PAS_T = 0.02;
const AXES = ["t1", "t4"];     // θ₃ et la pince restent dans les messages, toujours à 0 et 18

const pilote = {
  q: [10, -22, 0, 18],        // consigne exécutée (hors serveur)
  mesure: null,                 // dernière position mesurée par la carte
  cmd: [10, -22, 0, 18],      // réglage en cours dans l'interface (bras fantôme)
  cible: { ok: true, texte: "" },
  direct: true, vitesse: 60, onglet: "coord",
  mode: "lineaire", vitesseLigne: 120, boucle: false, points: [],
  plan: null,                   // lecture locale : { etapes, i, k, boucle }
  ws: null, liaison: "hors", etat: null, camera: null, config: "", urgenceLocale: 0,
  courbe: [], journal: [],
  espace: { cle: "", cellules: [], afficher: true },
  objets: {}, dernierDirect: 0, dernierMove: 0, videoGrande: false,
};
const el = id => document.getElementById(id);
const echapper = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const serveurPret = () => pilote.liaison === "ok";
const brasReel = () => serveurPret() ? !!(pilote.etat && pilote.etat.reel) : state.arduino.connected;
const enMouvement = () => serveurPret() ? !!(pilote.etat && pilote.etat.mouvement) : !!pilote.plan;

// ------------------------------------------------------------ calcul des trajets
function pointsDe(q) { return mgd3DDL(rad(q[0]), rad(q[1]), rad(q[2]), state.params); }
function refus(q) {
  const c = checkPosePhysicalConstraints(rad(q[0]), rad(q[1]), rad(q[2]), state.params, state.rover.dAv, state.rover.hRover, state.armContext === "rover");
  return c.ok ? null : c.msg;
}
/** Angles qui amènent le bout du bras (B) au point demandé, ou la raison du refus. */
function resoudre(xm, ym) {
  const r = mgi3DDL(xm, ym, Math.PI / 2, state.params);
  if (!r.ok) return { msg: "Point hors de portée du bras" };
  const q = [deg(r.t1), deg(r.t4), 0], msg = refus(q);
  return msg ? { msg } : { q };
}
const quintique = u => u * u * u * (10 + u * (-15 + 6 * u));
const melange = (a, b, s) => a.map((x, i) => x + (b[i] - x) * s);

function planArticulaire(q0, q1, f) {
  let duree = PAS_T;
  q0.forEach((x, i) => { const d = Math.abs(q1[i] - x); duree = Math.max(duree, 1.875 * d / (VMAX[i] * f), Math.sqrt(5.7735 * d / AMAX[i]) / f); });
  const n = Math.ceil(duree / PAS_T), pts = [];
  for (let i = 1; i <= n; i++) {
    const q = melange(q0, q1, quintique(i / n)), msg = refus(q);
    if (msg) throw new Error(`Trajet direct impossible : ${msg}`);
    pts.push(q);
  }
  return pts;
}
function planLineaire(q0, p, f, v = pilote.vitesseLigne) {
  const d = pointsDe(q0), x0 = d.B.x, y0 = d.B.y;
  const pose = s => {
    const r = resoudre(x0 + (p.xm - x0) * s, y0 + (p.ym - y0) * s);
    if (r.msg) throw new Error(r.msg);
    return [...r.q, q0[3]];
  };
  const L = Math.hypot(p.xm - x0, p.ym - y0), nc = Math.ceil(L / 3);
  for (let i = 1; i <= nc; i++) pose(i / nc);
  let duree = Math.max(PAS_T, 1.875 * L / (v * f)), pts = [];
  for (let essai = 0; essai < 4; essai++) {
    const n = Math.ceil(duree / PAS_T); pts = [];
    let exces = 1, prec = q0;
    for (let i = 1; i <= n; i++) {
      const q = pose(quintique(i / n));
      q.forEach((x, k) => { exces = Math.max(exces, Math.abs(x - prec[k]) / PAS_T / (VMAX[k] * f)); });
      pts.push(q); prec = q;
    }
    if (exces <= 1.02) break;
    duree *= exces * 1.02;
  }
  return pts;
}
/** Pose sûre, à l'écart des deux capteurs. */
const poseDepart = () => [Math.max(10, state.params.t1Min + 3), Math.min(-22, state.params.t4Max - 3), 0];
function planAller(q0, p, f) {
  const r = resoudre(p.xm, p.ym);
  if (!r.q) throw new Error(r.msg);
  const but = [...r.q, q0[3]], relais = [...poseDepart(), q0[3]];
  let erreur;
  for (const essai of [() => planArticulaire(q0, but, f), () => planLineaire(q0, p, f, 120),
                       () => [...planArticulaire(q0, relais, f), ...planArticulaire(relais, but, f)]]) {
    try { return essai(); } catch (e) { erreur = e; }
  }
  throw erreur;
}
function planTrajet(q0, points, f) {
  const etapes = []; let q = q0;
  points.forEach((p, i) => {
    let pts;
    try { pts = pilote.mode === "lineaire" && i > 0 ? planLineaire(q, p, f) : planAller(q, p, f); }
    catch (e) { throw new Error(`Point n° ${i + 1} : ${e.message}`); }
    q = pts[pts.length - 1];
    for (let k = 0; k < Math.round((p.pause || 0) / PAS_T); k++) pts.push(q);
    etapes.push({ nom: `Point ${i + 1}/${points.length}`, pts });
  });
  return etapes;
}

// ------------------------------------------------------------ messages
function noter(genre, texte) {
  const heure = new Date().toLocaleTimeString("fr-FR", { hour12: false });
  pilote.journal.unshift({ heure, genre, texte });
  pilote.journal.length = Math.min(pilote.journal.length, 80);
  const j = el("arm-journal");
  if (j) j.innerHTML = pilote.journal.map(l => `<div class="log-line">${l.heure} <span class="log-${l.genre}">●</span> ${echapper(l.texte)}</div>`).join("");
}
function annoncer(texte, erreur = false) {
  if (erreur) sonner(260);
  if (!erreur && !Reglages.valeurs.notifications) return noter("rx", texte);
  const a = el("arm-annonce");
  a.textContent = texte;
  a.className = "annonce " + (erreur ? "annonce-err" : "annonce-ok");
  a.style.display = "block";
  clearTimeout(annoncer.minuterie);
  annoncer.minuterie = setTimeout(() => { a.style.display = "none"; }, erreur ? 9000 : 4000);
  noter(erreur ? "err" : "rx", texte);
}

// ------------------------------------------------------------ serveur Python
function adresseServeur() {
  let choisie = null;
  try { choisie = localStorage.getItem("eguard_serveur"); } catch (e) {}
  if (choisie) return choisie;
  return ["127.0.0.1", "localhost"].includes(location.hostname) ? location.host : "127.0.0.1:8000";
}
function envoyer(message) {
  if (!pilote.ws || pilote.ws.readyState !== WebSocket.OPEN) return false;
  pilote.ws.send(JSON.stringify({ vitesse: pilote.vitesse, ...message }));
  return true;
}
function basculerServeur() { pilote.ws ? fermerServeur() : ouvrirServeur(true); }
/** Après une perte de liaison : un essai toutes les 3 s, pendant une minute. */
function reessayer() {
  clearTimeout(pilote.minuterieServeur);
  if (pilote.essais > 0) pilote.minuterieServeur = setTimeout(() => { pilote.essais--; ouvrirServeur(); }, 3000);
}
function fermerServeur() {
  pilote.essais = 0; clearTimeout(pilote.minuterieServeur);
  const ws = pilote.ws;
  pilote.ws = null; pilote.liaison = "hors"; pilote.etat = pilote.camera = null; pilote.mesure = null;
  if (ws) ws.close();
  majLiaison(); majCamera();
}
function ouvrirServeur(manuel = false) {
  if (pilote.ws) return;
  if (state.arduino.connected) { annoncer("Fermez d'abord la connexion USB directe.", true); return; }
  let ws;
  try { ws = new WebSocket(`ws://${adresseServeur()}/ws`); }
  catch (e) { annoncer("Adresse du serveur invalide (voir Configuration).", true); return; }
  pilote.ws = ws; pilote.liaison = "connexion"; majLiaison();
  ws.onopen = () => {
    if (pilote.ws !== ws) return;
    arreterLocal();
    pilote.essais = 0;
    pilote.liaison = "ok"; pilote.config = ""; pilote.recaler = true;
    envoyerConfiguration();
    if (state.mission.estop) envoyer({ type: "urgence", active: true });
    envoyer({ type: "ports" });
    majLiaison(); noter("rx", "Serveur Python connecté");
  };
  ws.onmessage = e => { if (pilote.ws === ws) recevoir(JSON.parse(e.data)); };
  ws.onclose = () => {
    if (pilote.ws !== ws) return;
    const etait = pilote.liaison, reste = pilote.essais;
    fermerServeur();
    if (etait === "ok") {
      pilote.essais = Reglages.valeurs.reconnexion ? 20 : 0;
      annoncer("Connexion au serveur perdue : le bras a été arrêté." + (pilote.essais ? " Nouvel essai toutes les 3 s." : ""), true);
      reessayer();
    } else if (reste) { pilote.essais = reste; reessayer(); }
    else if (manuel) annoncer("Serveur introuvable : lancez demarrer_serveur.bat sur cet ordinateur.", true);
  };
}
function envoyerConfiguration() {
  if (!serveurPret()) return;
  const p = state.params, c = { type: "configurer", L1: p.L1, L2: p.L2, L3: p.L3, a: p.a, h0: p.h0, sur_rover: state.armContext === "rover", dAv: state.rover.dAv, hRover: state.rover.hRover };
  const cle = JSON.stringify(c);
  if (cle !== pilote.config && envoyer(c)) pilote.config = cle;
}
function recevoir(m) {
  if (m.type === "etat") {
    const avant = pilote.etat;
    pilote.etat = m; pilote.mesure = m.mesure; pilote.q = m.consigne;
    if (pilote.recaler) { pilote.recaler = false; pilote.cmd = [...m.consigne]; rafraichirCommande(); }
    if (m.reel && !(avant && avant.reel)) {
      // Bras réel : aucun mouvement sans bouton « Exécuter » tant que l'utilisateur ne l'active pas
      pilote.direct = false; majDirect();
    }
    if (!avant || avant.reel !== m.reel || avant.reference !== m.reference || avant.origine !== m.origine) majLiaison();
    if (avant && avant.origine && !m.origine && m.reference) { pilote.cmd = [...m.consigne]; rafraichirCommande(); }
    if (m.urgence !== state.mission.estop && performance.now() - pilote.urgenceLocale > 600) appliquerUrgence(m.urgence);
    afficherPosition();
  } else if (m.type === "camera") { pilote.camera = m; majCamera(); }
  else if (m.type === "journal") noter(m.genre, m.texte);
  else if (m.type === "info") annoncer(m.texte);
  else if (m.type === "erreur") { if (m.pour === "configurer") pilote.config = ""; annoncer(m.texte, true); }
  else if (m.type === "ports") {
    el("sel-port").innerHTML = m.ports.length ? m.ports.map(p => `<option value="${echapper(p.port)}">${echapper(p.nom)}</option>`).join("") : `<option value="">Aucune carte détectée</option>`;
    // Port choisi dans Configuration : présélectionné, et ouvert une seule fois si la connexion automatique est active
    const prevu = Reglages.valeurs.port;
    if (prevu && m.ports.some(p => p.port === prevu) && !(pilote.etat && pilote.etat.reel)) {
      el("sel-port").value = prevu;
      if (pilote.portAuto) { pilote.portAuto = false; envoyer({ type: "connecter", port: prevu }); }
    }
  } else if (m.type === "point") {
    choisirCible(Math.round(xmVisee()), m.ym);
    const libre = Math.abs(m.zm) <= 8;
    annoncer(`Point visé : y = ${m.ym.toFixed(0)} mm, écart latéral ${m.zm.toFixed(0)} mm` + (libre ? "" : ". Hors du plan du bras : décalez le rover."), !libre);
  }
}
function basculerCarte() {
  if (pilote.etat && pilote.etat.reel) return envoyer({ type: "deconnecter" });
  const port = el("sel-port").value;
  if (!port) { envoyer({ type: "ports" }); return annoncer("Aucune carte détectée : branchez l'Arduino en USB puis réessayez.", true); }
  envoyer({ type: "connecter", port });
}
function majLiaison() {
  const L = pilote.liaison, e = pilote.etat, usb = state.arduino.connected, reel = brasReel();
  const pret = L === "ok";
  el("srv-etat").textContent = pret ? "Connecté" : L === "connexion" ? "Connexion…" : "Hors ligne";
  el("srv-etat").className = "badge " + (pret ? "badge-ok" : "badge-warn");
  el("btn-srv").textContent = pilote.ws ? "Déconnecter" : "Connecter le serveur";
  el("bloc-carte").style.display = pret ? "block" : "none";
  el("bloc-usb").style.display = pret ? "none" : "block";
  el("btn-carte").textContent = e && e.reel ? "Débrancher" : "Connecter";
  el("sel-port").disabled = !!(e && e.reel);
  el("btn-usb").textContent = usb ? "Fermer l'USB direct" : "USB direct, sans serveur";
  const sans = reel && !(usb ? pilote.usbReference : e && e.reference);
  el("alerte-origine").style.display = sans && !(e && e.origine) ? "flex" : "none";
  majHoming(); majVoyants();
  const mb = el("arm-meas-badge");
  mb.className = "badge " + (reel ? "badge-ok" : "badge-warn");
  mb.textContent = reel ? "ARDUINO" : "VIRTUEL";
}

/** Bouton et badge du homing, voyants des deux capteurs. */
function majHoming() {
  const e = serveurPret() ? pilote.etat : null, usb = state.arduino.connected;
  const enCours = usb ? !!pilote.usbOrigine : !!(e && e.origine) || !!(pilote.plan && pilote.plan.homing), fait = usb ? !!pilote.usbReference : !!(e && e.reference);
  const [t, k] = enCours ? ["EN COURS", "badge-warn"] : !brasReel() ? ["SIMULÉ", "badge-ok"] : fait ? ["FAIT", "badge-ok"] : ["À FAIRE", "badge-err"];
  const b = el("homing-etat"); if (b.textContent !== t) { b.textContent = t; b.className = "badge " + k; }
  el("btn-homing").disabled = enCours;
  [state.fc1Active, state.fc2Active].forEach((touche, i) => {
    const l = el("lampe-fc" + (i + 1));
    if (l.classList.contains("touche") === touche) return;
    l.classList.toggle("touche", touche); l.querySelector("em").textContent = touche ? "TOUCHÉ" : "libre";
  });
}

// ------------------------------------------------------------ USB direct (WebSerial)
async function toggleArduinoConnection() {
  const a = state.arduino;
  if (a.connected) {
    arreterLocal(); ecrireUsb("STOP");
    a.connected = false;
    try { if (a.reader) await a.reader.cancel(); } catch (e) {}
    try { if (a.writer) { await a.writer.ready; a.writer.releaseLock(); } } catch (e) {}
    try { await a.fermeture; if (a.port) await a.port.close(); } catch (e) {}
    a.reader = a.writer = a.port = null; pilote.mesure = null;
    noter("rx", "USB direct fermé"); majLiaison(); return;
  }
  if (pilote.ws) return annoncer("Déconnectez d'abord le serveur Python.", true);
  if (!("serial" in navigator)) return annoncer("USB direct disponible seulement dans Chrome ou Edge.", true);
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: a.baudRate });
    arreterLocal();
    Object.assign(a, { port, connected: true, writer: port.writable.getWriter() });
    pilote.usbReference = pilote.usbOrigine = false; pilote.usbFC = null; pilote.direct = false; majDirect();
    noter("rx", "USB direct ouvert"); majLiaison();
    lireUsb(port);
  } catch (e) { annoncer(`Connexion USB impossible : ${e.message}`, true); }
}
async function lireUsb(port) {
  const a = state.arduino, decodeur = new TextDecoderStream();
  a.fermeture = port.readable.pipeTo(decodeur.writable).catch(() => {});
  a.reader = decodeur.readable.getReader();
  let tampon = "";
  try {
    while (a.connected) {
      const { value, done } = await a.reader.read();
      if (done) break;
      tampon += value;
      const lignes = tampon.split(/\r?\n/); tampon = lignes.pop();
      lignes.forEach(l => traiterLigneUsb(l.trim()));
    }
  } catch (e) {}
  if (a.connected) { a.connected = false; pilote.plan = null; pilote.mesure = null; majLiaison(); annoncer("Carte débranchée.", true); }
}
function traiterLigneUsb(ligne) {
  if (!ligne) return;
  const c = {};
  for (const m of ligne.matchAll(/\b(T1|T4|T3|G|R|F):([-+]?\d+(?:\.\d+)?)/g)) c[m[1]] = parseFloat(m[2]);
  if ("T1" in c && "T4" in c) {
    pilote.mesure = [c.T1, c.T4, 0, 18]; state.arduino.lastRxAt = Date.now(); pilote.usbFC = c.F;
    const ref = c.R !== undefined ? c.R === 1 : true;
    if (ref !== pilote.usbReference) { pilote.usbReference = ref; if (!ref) arreterLocal(); else { pilote.q = [...pilote.mesure]; pilote.cmd = [...pilote.mesure]; rafraichirCommande(); } majLiaison(); }
    afficherPosition();
  } else {
    if (/homing en cours/.test(ligne)) pilote.usbOrigine = true;
    if (ligne === "HOMED" || ligne.startsWith("ERR")) pilote.usbOrigine = false;
    if (ligne.startsWith("ERR")) annoncer(ligne.slice(4), true); else noter("rx", ligne);
    majHoming();
  }
}
function ecrireUsb(ligne) {
  const w = state.arduino.writer;
  if (state.arduino.connected && w) w.write(new TextEncoder().encode(ligne + "\n")).catch(e => noter("err", `Envoi USB : ${e.message}`));
}

// ------------------------------------------------------------ mouvement local
function arreterLocal() { pilote.plan = null; }
function lancerLocal(construire, boucle = false) {
  if (state.mission.estop) return annoncer("Arrêt d'urgence actif : levez-le avant de commander le bras.", true);
  if (state.arduino.connected && !pilote.usbReference) return annoncer("Faites d'abord le homing.", true);
  try {
    if (state.arduino.connected && pilote.mesure && !pilote.plan) pilote.q = [...pilote.mesure];
    const etapes = construire([...pilote.q], pilote.vitesse / 100);
    pilote.plan = { etapes, i: 0, k: 0, boucle, reste: 0 };
  } catch (e) { annoncer(e.message, true); }
}
/** Appelé à chaque image par animate(). */
function pilotageTic(dt) {
  if (state.appMode !== "simulation") return;
  const L = pilote.plan;
  if (L && !serveurPret() && !state.mission.estop) {
    L.reste += dt;
    while (L.reste >= PAS_T && pilote.plan) {
      L.reste -= PAS_T;
      const e = L.etapes[L.i];
      pilote.q = e.pts[L.k++];
      if (L.k >= e.pts.length) {
        L.k = 0;
        if (++L.i >= L.etapes.length) { if (L.boucle) L.i = 1; else { pilote.plan = null; noter("rx", "Mouvement terminé"); } }
      }
    }
    const t = performance.now();
    if (state.arduino.connected && (t - pilote.dernierMove > 40 || !pilote.plan)) { pilote.dernierMove = t; envoyerMove(); }
    afficherPosition();
  }
}
const envoyerMove = () => ecrireUsb(`MOVE T1=${pilote.q[0].toFixed(2)} T4=${pilote.q[1].toFixed(2)} T3=${pilote.q[2].toFixed(2)} G=${pilote.q[3].toFixed(1)}`);

/** Recopie la position réelle (ou simulée) dans la scène 3D et les tableaux. */
function afficherPosition() {
  const q = pilote.mesure || pilote.q;
  const t = performance.now() / 1000, d = pilote.courbe[pilote.courbe.length - 1];
  if (!d || t - d.t > 0.06) { pilote.courbe.push({ t, q: [...q], c: [...pilote.q] }); while (pilote.courbe.length && t - pilote.courbe[0].t > 12) pilote.courbe.shift(); }
  if (state.appMode !== "simulation") return;
  state.t1 = rad(q[0]); state.t4 = rad(q[1]); state.t3 = rad(q[2]);
  // État réel des capteurs si une carte est branchée, sinon contact calculé
  const fc = serveurPret() && pilote.etat ? pilote.etat.fc : state.arduino.connected ? pilote.usbFC : null;
  [state.fc1Active, state.fc2Active] = fc == null ? contactsFC(q[0], q[1]) : [!!(fc & 1), !!(fc & 2)];
  updateUI(); majHoming();
}

// ------------------------------------------------------------ commandes de l'interface
function ouvrirOngletBras(o) {
  pilote.onglet = o;
  state.simMode = o === "joint" ? "mgd" : "mgi";
  for (const k of ["coord", "joint", "trajet", "camera"]) {
    el("tab-" + k).classList.toggle("active", k === o);
    el("panel-" + k).style.display = k === o ? "block" : "none";
  }
  majCamera(); tracerTrajet(); updateArmPose3D();
}
function majDirect() { for (const c of document.querySelectorAll(".chk-direct")) c.checked = pilote.direct; }
function reglerDirect(actif) {
  if (actif && brasReel() && !confirm("Le bras réel va suivre immédiatement chaque déplacement des curseurs.\nLa zone autour du bras est-elle dégagée ?")) actif = false;
  pilote.direct = actif; majDirect();
}
function reglerVitesse(v) {
  pilote.vitesse = clamp(parseFloat(v) || 60, 5, Reglages.valeurs.vitesseMax);
  for (const id of ["sl-vit", "num-vit"]) el(id).value = pilote.vitesse;
}
function reglerVitesseLigne(v) {
  pilote.vitesseLigne = clamp(parseFloat(v) || 120, 10, 400);
  for (const id of ["sl-vlig", "num-vlig"]) el(id).value = pilote.vitesseLigne;
}
function rafraichirCommande() {
  const p = pointsDe(pilote.cmd), poser = (id, v, n = 1) => {
    const s = el("sl-" + id), c = el("num-" + id);
    if (s) s.value = v;
    if (c && document.activeElement !== c) c.value = Number(v).toFixed(n);
  };
  AXES.forEach((k, i) => poser(k, pilote.cmd[i]));
  if (pilote.cible.ok) { poser("xm", p.M.x, 0); poser("ym", p.M.y, 0); }
  state.target.xm = p.M.x; state.target.ym = p.M.y; state.target.phi = p.phi;
  const t = el("cible-etat");
  t.textContent = pilote.cible.ok ? "● Atteignable" : `▲ Hors de l'espace de travail : ${pilote.cible.texte}`;
  t.className = "cible-etat " + (pilote.cible.ok ? "c-ok" : "c-err");
  el("btn-aller").disabled = !pilote.cible.ok; proposerProche();
  majFantome(); tracerTrajet(); demanderEspace(); updateArmPose3D(); demander2D();
}
/** Après un réglage : suit en direct si l'option est active. */
function suivreCommande() {
  if (!pilote.direct || !pilote.cible.ok || state.mission.estop) return;
  if (serveurPret()) {
    clearTimeout(pilote.minuterieDirect);
    const partir = () => { pilote.dernierDirect = performance.now(); const [t1, t4, t3, pince] = pilote.cmd; envoyer({ type: "articulations", t1, t4, t3, pince, direct: true }); };
    const attente = 60 - (performance.now() - pilote.dernierDirect);
    if (attente <= 0) partir(); else pilote.minuterieDirect = setTimeout(partir, attente);
  } else if (state.arduino.connected) {
    lancerLocal((q, f) => [{ nom: "Direct", pts: planArticulaire(q, pilote.cmd, f) }]);
  } else { pilote.plan = null; pilote.q = [...pilote.cmd]; afficherPosition(); }
}
function onAngleInput(axe, val) {
  const v = parseFloat(val), i = AXES.indexOf(axe);
  if (Number.isNaN(v)) return;
  const essai = [...pilote.cmd]; essai[i] = v;
  const l = applyLimitSwitchConstraint(rad(essai[0]), rad(essai[1]), rad(essai[2]));
  const q = [deg(l.t1), deg(l.t4), 0, essai[3]];
  pilote.cible = { ok: !refus(q), texte: refus(q) || "" };
  if (pilote.cible.ok) pilote.cmd = q;
  pilote.cible.ok = true; rafraichirCommande(); suivreCommande();
}
function onTargetInput(axe, val) {
  const v = parseFloat(val); if (Number.isNaN(v)) return;
  for (const pre of ["sl-", "num-"]) if (document.activeElement !== el(pre + axe)) el(pre + axe).value = v;
  viser(+el("num-xm").value, +el("num-ym").value);
}
function viser(xm, ym) {
  const r = resoudre(xm, ym);
  pilote.cible = r.q ? { ok: true, texte: "" } : { ok: false, texte: r.msg };
  if (r.q) pilote.cmd = [...r.q, pilote.cmd[3]];
  rafraichirCommande(); suivreCommande();
}
function choisirCible(xm, ym) {
  for (const [k, v] of [["xm", xm], ["ym", ym]]) { el("sl-" + k).value = v; el("num-" + k).value = Math.round(v); }
  const direct = pilote.direct; pilote.direct = direct && !brasReel();
  viser(xm, ym);
  pilote.direct = direct;
}
/** Point refusé : propose le point de l'espace de travail le plus proche. */
function proposerProche() {
  const b = el("btn-proche"); b.hidden = pilote.cible.ok;
  if (b.hidden) return;
  calculerEspace();
  const x = +el("num-xm").value, y = +el("num-ym").value;
  let m = null;
  for (const c of pilote.espace.cellules) { const d = Math.hypot(c.x - x, c.y - y); if (!m || d < m.d) m = { d, x: c.x, y: c.y }; }
  pilote.proche = m; b.hidden = !m;
  if (m) b.textContent = `Prendre le plus proche : x = ${m.x}, y = ${m.y} mm`;
}
const viserPlusProche = () => { if (pilote.proche) choisirCible(pilote.proche.x, pilote.proche.y); };
/** Confirmation avant un mouvement du vrai bras, si elle est demandée dans Configuration. */
const accord = () => !Reglages.valeurs.confirmer || !brasReel() || confirm("Le vrai bras va bouger. La zone est-elle dégagée ?");
function allerAuPoint() {
  if (!accord()) return;
  const p = { xm: +el("num-xm").value, ym: +el("num-ym").value, phi: null };
  if (serveurPret()) envoyer({ type: "aller", ...p });
  else lancerLocal((q, f) => [{ nom: "Déplacement", pts: planAller(q, p, f) }]);
  noter("tx", `Aller en x=${p.xm}, y=${p.ym}`);
}
function executerArticulations(q = pilote.cmd) {
  if (!accord()) return;
  const [t1, t4, t3, pince] = q;
  if (serveurPret()) envoyer({ type: "articulations", t1, t4, t3, pince });
  else lancerLocal((q0, f) => {
    const relais = [...poseDepart(), q0[3]];
    try { return [{ nom: "Déplacement", pts: planArticulaire(q0, q, f) }]; }
    catch (e) { return [{ nom: "Dégagement", pts: planArticulaire(q0, relais, f) }, { nom: "Déplacement", pts: planArticulaire(relais, q, f) }]; }
  });
  noter("tx", `θ₁=${t1.toFixed(1)}° θ₄=${t4.toFixed(1)}°`);
}
function applyArmPreset(nom) {
  let q = poseDepart();
  if (nom === "folded") {
    const f = getArmFoldedAngles(); q = [deg(f.t1), deg(f.t4), 0];
    if (refus(q)) return annoncer("La pose repliée n'est pas atteignable avec ce montage.", true);
  }
  pilote.cmd = [...q, pilote.cmd[3]]; pilote.cible = { ok: true, texte: "" };
  rafraichirCommande(); executerArticulations();
}
function homeArmToLimitSwitches() {
  if (state.capteursLoin.length) return annoncer(`Le bras ne peut pas toucher ${state.capteursLoin.join(" et ")} avec ces dimensions : homing impossible.`, true);
  if (!accord()) return;
  if (serveurPret()) return envoyer({ type: "origine" });
  const p = state.params, but = [p.t1Min, p.t4Max, 0];
  if (state.arduino.connected) {
    if (state.mission.estop) return annoncer("Arrêt d'urgence actif.", true);
    arreterLocal(); ecrireUsb(`HOME T1=${but[0].toFixed(2)} T4=${but[1].toFixed(2)}`); pilote.usbOrigine = true; majHoming(); return noter("tx", "Homing");
  }
  pilote.cmd = [...but, pilote.cmd[3]]; pilote.cible = { ok: true, texte: "" };
  rafraichirCommande(); executerArticulations();
  if (pilote.plan) pilote.plan.homing = true;
  majHoming();
}
function stopArmMotion() {
  arreterLocal(); clearTimeout(pilote.minuterieDirect);
  if (serveurPret()) envoyer({ type: "stop" }); else ecrireUsb("STOP");
  noter("err", "Arrêt du mouvement");
}
/** L'arrêt d'urgence de la page arrête aussi le bras réel. */
function urgencePilotage(active) {
  pilote.urgenceLocale = performance.now();
  arreterLocal(); clearTimeout(pilote.minuterieDirect);
  if (!envoyer({ type: "urgence", active }) && active) ecrireUsb("STOP");
}

// ------------------------------------------------------------ trajets
function sauverPoints() { try { localStorage.setItem("eguard_trajet", JSON.stringify(pilote.points)); } catch (e) {} }
function chargerPoints() {
  try {
    const l = JSON.parse(localStorage.getItem("eguard_trajet") || "[]");
    if (Array.isArray(l)) pilote.points = l.filter(p => p && Number.isFinite(p.xm) && Number.isFinite(p.ym)).slice(0, 100).map(p => ({ xm: p.xm, ym: p.ym, pause: +p.pause || 0 }));
  } catch (e) {}
}
function ajouterPoint(p) {
  if (pilote.points.length >= 100) return annoncer("Un trajet est limité à 100 points.", true);
  pilote.points.push({ xm: Math.round(p.xm), ym: Math.round(p.ym), pause: 0 });
  listerPoints();
}
function ajouterPositionActuelle() {
  const q = pilote.mesure || pilote.q, p = pointsDe(q);
  ajouterPoint({ xm: p.B.x, ym: p.B.y });
}
/** Carré le plus grand possible, au plus près de la position actuelle. */
function exempleTrajet() {
  calculerEspace();
  const M = pointsDe(pilote.q).B, libre = (x, y) => !resoudre(x, y).msg;
  const centres = [...pilote.espace.cellules].sort((a, b) => Math.hypot(a.x - M.x, a.y - M.y) - Math.hypot(b.x - M.x, b.y - M.y));
  for (const c of [80, 60, 40, 20]) {
    const carre = centres.find(o => { for (let k = -c / 2; k <= c / 2; k += 5) if (![-c / 2, c / 2].every(b => libre(o.x + b, o.y + k) && libre(o.x + k, o.y + b))) return false; return true; });
    if (!carre) continue;
    pilote.points = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => ({ xm: carre.x + a * c / 2, ym: carre.y + b * c / 2, pause: 0 }));
    return listerPoints();
  }
  annoncer("Aucun carré possible avec ces dimensions.", true);
}
function viderPoints() { if (!pilote.points.length || confirm("Effacer tous les points du trajet ?")) { pilote.points = []; listerPoints(); } }
function modifierPoint(i, champ, val) {
  const v = parseFloat(val);
  if (Number.isNaN(v)) return listerPoints();
  const bornes = { xm: [-400, 800], ym: [-200, 900], pause: [0, 30] }[champ];
  pilote.points[i][champ] = clamp(v, ...bornes);
  listerPoints();
}
function deplacerPoint(i, sens) {
  const L = pilote.points, j = i + sens;
  if (j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]]; listerPoints();
}
function listerPoints() {
  sauverPoints();
  const champ = (p, i, k, ph = "") => `<input type="number" aria-label="${k} du point ${i + 1}" value="${p[k] ?? ""}" placeholder="${ph}" onchange="modifierPoint(${i},'${k}',this.value)">`;
  el("liste-points").innerHTML = pilote.points.length ? `<table class="points"><thead><tr><th>#</th><th>x<sub>B</sub></th><th>y<sub>B</sub></th><th>Pause</th><th></th></tr></thead><tbody>` +
    pilote.points.map((p, i) => `<tr id="pt-${i}"><td>${i + 1}</td><td>${champ(p, i, "xm")}</td><td>${champ(p, i, "ym")}</td><td>${champ(p, i, "pause")}</td><td class="pt-act"><button title="Monter" aria-label="Monter" onclick="deplacerPoint(${i},-1)">↑</button><button title="Supprimer" aria-label="Supprimer" onclick="pilote.points.splice(${i},1);listerPoints()">✕</button></td></tr>`).join("") + "</tbody></table>"
    : `<div class="diag" style="margin:0 0 8px;">Cliquez dans la vue 2D pour placer des points, ou ajoutez la position actuelle du bras.</div>`;
  tracerTrajet(); demander2D();
}
function reglerModeTrajet(m) {
  pilote.mode = m;
  el("btn-traj-lin").classList.toggle("active", m === "lineaire");
  el("btn-traj-art").classList.toggle("active", m === "articulaire");
  tracerTrajet();
}
function lancerTrajet() {
  const pts = pilote.points;
  if (!pts.length) return annoncer("Ajoutez au moins un point au trajet.", true);
  if (pilote.boucle && pts.length < 2) return annoncer("Une boucle demande au moins deux points.", true);
  if (!accord()) return;
  if (serveurPret()) envoyer({ type: "trajet", points: pts, mode: pilote.mode, vitesse_ligne: pilote.vitesseLigne, boucle: pilote.boucle });
  else lancerLocal((q, f) => planTrajet(q, pilote.boucle ? [...pts, pts[0]] : pts, f), pilote.boucle);
  noter("tx", `Trajet de ${pts.length} point${pts.length > 1 ? "s" : ""}${pilote.boucle ? ", en boucle" : ""}`);
}

// ------------------------------------------------------------ caméra
function basculerCamera() {
  if (!serveurPret()) return annoncer("La caméra demande le serveur Python : connectez-le d'abord.", true);
  envoyer(pilote.camera && pilote.camera.active ? { type: "camera_arreter" } : { type: "camera_demarrer", index: +el("cam-index").value });
}
function reglerCamera() { envoyer({ type: "camera_regler", couleur: el("cam-couleur").value, hauteur: +el("cam-hauteur").value || 80, carre: +el("cam-carre").value || 30 }); }
function cliquerVideo(e) {
  const i = e.currentTarget;
  if (!i.naturalWidth) return;
  envoyer({ type: "camera_point", u: e.offsetX * i.naturalWidth / i.clientWidth, v: e.offsetY * i.naturalHeight / i.clientHeight, plan: +el("cam-plan").value || 0 });
}
/** Sans pince, le bras vient au-dessus de l'objet, sans le toucher. */
const GARDE_OBJET = 25;
const xmVisee = () => xmObjet() + (+el("cam-hauteur").value || 80) / 2 + GARDE_OBJET;
function viserObjetCamera(ym) { ouvrirOngletBras("coord"); choisirCible(Math.round(xmVisee()), Math.round(ym)); }
function xmObjet() { return (+el("cam-hauteur").value || 80) / 2 + (+el("cam-plan").value || 0) - state.params.h0 - (state.armContext === "rover" ? state.rover.hRover : 0); }
function majCamera() {
  const c = pilote.camera, actif = !!(c && c.active), carte = el("carte-video"), image = el("video-cam");
  const voir = actif && pilote.onglet === "camera" && state.appMode === "simulation";
  carte.style.display = voir ? "block" : "none";
  if (voir && !image.dataset.actif) { image.dataset.actif = "1"; image.src = `http://${adresseServeur()}/api/camera/flux?t=${Date.now()}`; }
  if (!voir && image.dataset.actif) { delete image.dataset.actif; image.removeAttribute("src"); }
  el("btn-cam").textContent = actif ? "Arrêter la caméra" : "Démarrer la caméra";
  el("cam-hors-serveur").style.display = serveurPret() ? "none" : "block";
  el("lien-mire").href = `http://${adresseServeur()}/api/camera/mire`;
  let texte = "Démarrez la caméra.";
  if (c && c.erreur) texte = c.erreur;
  else if (c && !c.optique) texte = "Étape 1 : calibrez l'optique.";
  else if (c && !c.prete) texte = "Étape 2 : indiquez la position de la mire.";
  else if (c && !c.resolution_ok) texte = "La résolution a changé : refaites la calibration.";
  else if (actif) texte = c.objets.length ? "" : `Aucun objet ${c.couleur} visible.`;
  else if (c) texte = "Caméra calibrée. Démarrez-la pour détecter les objets.";
  el("cam-etat").textContent = texte; el("cam-etat").style.display = texte ? "block" : "none";
  el("calib-vues").textContent = c ? `${c.vues} / ${c.vues_min} vues` + (c.optique ? ` · optique : ${c.erreur_optique} px` : "") : "—";
  const objets = actif ? c.objets : [], cle = JSON.stringify([objets, state.armContext, el("cam-hauteur").value, el("cam-plan").value]);
  if (cle !== pilote.cleObjets) {
    pilote.cleObjets = cle;
    const xm = xmObjet();
    el("cam-objets").innerHTML = objets.map(o => {
      const portee = resoudre(xmVisee(), o.ym).q, decale = Math.abs(o.zm) > 8;
      const note = decale ? `Décaler le rover de ${Math.abs(o.zm).toFixed(0)} mm vers la ${o.zm > 0 ? "droite" : "gauche"}` : portee ? "À portée" : "Hors de portée";
      return `<div class="cdc-item"><span><b>Objet ${o.n}</b> · y ${o.ym.toFixed(0)} · z ${o.zm >= 0 ? "+" : ""}${o.zm.toFixed(0)} mm<br><small class="${decale || !portee ? "c-warn" : "c-ok"}">${note}</small></span><button class="btn btn-sm motion-ctrl" ${decale || !portee ? "disabled" : ""} onclick="viserObjetCamera(${o.ym})">Viser</button></div>`;
    }).join("");
    majObjets3D(objets, xm);
  }
}

// ------------------------------------------------------------ scène 3D
function initScene() {
  const O = pilote.objets;
  O.groupe = new THREE.Group(); O.espace = new THREE.Group(); O.cylindres = new THREE.Group();
  O.fantome = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf97316 }));
  O.bout = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
  O.trajet = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true }));
  O.reperes = new THREE.Group();
  O.groupe.add(O.espace, O.cylindres, O.fantome, O.bout, O.trajet, O.reperes);
  armMountGroup.add(O.groupe);
}
const vers3D = (x, y, z = 0) => new THREE.Vector3(y, state.params.h0 + x, z);
function vider(g) { for (const o of [...g.children]) { g.remove(o); o.traverse(c => { if (c.geometry) c.geometry.dispose(); }); } }

function majFantome() {
  const O = pilote.objets, p = pointsDe(pilote.cmd), q = pilote.mesure || pilote.q;
  O.fantome.geometry.dispose();
  O.fantome.geometry = new THREE.BufferGeometry().setFromPoints([vers3D(0, 0, 20), vers3D(p.A.x, p.A.y, 20), vers3D(p.B.x, p.B.y, 20)]);
  O.bout.position.copy(vers3D(p.B.x, p.B.y, 0));
  O.fantome.visible = O.bout.visible = Math.max(...q.slice(0, 3).map((v, i) => Math.abs(v - pilote.cmd[i]))) > 1.2 && pilote.onglet !== "trajet";
}
/** Aperçu : vert si le bras peut suivre, rouge là où il ne peut pas. */
function tracerTrajet() {
  const O = pilote.objets; if (!O.groupe) return;
  vider(O.reperes); pilote.apercu = [];
  const pts = pilote.points, pos = [], col = [];
  O.trajet.visible = O.reperes.visible = pilote.onglet === "trajet" && pts.length > 0;
  if (O.trajet.visible) {
    const sommets = pts.map(p => ({ ...p, r: resoudre(p.xm, p.ym) }));
    const paires = sommets.slice(1).map((b, i) => [sommets[i], b]);
    if (pilote.boucle && sommets.length > 1) paires.push([sommets[sommets.length - 1], sommets[0]]);
    for (const [a, b] of paires) {
      const n = Math.max(2, Math.ceil(Math.hypot(b.xm - a.xm, b.ym - a.ym) / 6)), libre = pilote.mode === "articulaire" && a.r.q && b.r.q;
      let prec = { x: a.xm, y: a.ym };
      for (let i = 1; i <= n; i++) {
        const s = i / n; let x, y, ok;
        if (libre) { const q = melange(a.r.q, b.r.q, s), m = pointsDe(q).B; x = m.x; y = m.y; ok = !refus(q); }
        else { x = a.xm + (b.xm - a.xm) * s; y = a.ym + (b.ym - a.ym) * s; ok = !resoudre(x, y).msg; }
        for (const v of [vers3D(prec.x, prec.y), vers3D(x, y)]) { pos.push(v.x, v.y, v.z); col.push(...(ok ? [0.02, 0.6, 0.41] : [0.86, 0.15, 0.15])); }
        pilote.apercu.push({ a: prec, b: { x, y }, ok }); prec = { x, y };
      }
    }
    sommets.forEach((p, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(5, 14, 10), new THREE.MeshBasicMaterial({ color: p.r.q ? 0x059669 : 0xdc2626 }));
      m.position.copy(vers3D(p.xm, p.ym)); O.reperes.add(m);
      const l = el("pt-" + i); if (l) { l.classList.toggle("pt-err", !p.r.q); l.title = p.r.msg || ""; }
    });
  }
  O.trajet.geometry.dispose(); O.trajet.geometry = new THREE.BufferGeometry();
  O.trajet.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  O.trajet.geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
}
function majObjets3D(objets, xm) {
  const g = pilote.objets.cylindres, h = +el("cam-hauteur").value || 80, r = 15;
  vider(g);
  for (const o of objets) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), new THREE.MeshStandardMaterial({ color: Math.abs(o.zm) > 8 ? 0x94a3b8 : 0xf97316, roughness: 0.6 }));
    c.position.copy(vers3D(xm, o.ym, o.zm)); c.castShadow = true; g.add(c);
  }
}

// Espace atteignable : une grille de 10 mm, chaque case testée avec les limites réelles du bras.
// Le bras est plan : l'épaisseur du volume n'est là que pour le rendre visible.
const CASE = 10, DEMI_EPAISSEUR = 8;
function demanderEspace() {
  if (state.appMode !== "simulation") return;
  clearTimeout(pilote.minuterieEspace);
  pilote.minuterieEspace = setTimeout(calculerEspace, 120);
}
function calculerEspace() {
  const p = state.params, rover = state.armContext === "rover";
  const cleBase = [p.L1, p.L2, p.L3, p.a, p.h0, rover, state.rover.dAv, state.rover.hRover].join();
  const E = pilote.espace;
  if (E.base === cleBase) return;
  E.base = cleBase; E.cellules = [];
  {
    const R = p.L1 + p.L2 + p.L3, bas = -(p.h0 + (rover ? state.rover.hRover : 0));
    for (let x = Math.floor(bas / CASE) * CASE; x <= R; x += CASE)
      for (let y = -120; y <= R; y += CASE)
        if (Math.hypot(x, y) <= R && resoudre(x, y).q) E.cellules.push({ x, y, n: 2 });
  }
  dessinerEspace(); demander2D();
}
/** Contour exact de l'espace de travail, le même en 3D et en 2D. */
function contourEspace() {
  const E = pilote.espace, p = state.params, R = Math.ceil((p.L1 + p.L2 + p.L3) / CASE) * CASE + CASE;
  const bas = Math.floor(-(p.h0 + (state.armContext === "rover" ? state.rover.hRover : 0)) / CASE) * CASE - CASE;
  return zoneEnMemoire("bras", E.base, () => { const n = new Set(E.cellules.map(o => `${o.x},${o.y}`)); return contourDe((x, y) => resoudre(x, y).q, (x, y) => n.has(`${x},${y}`), [bas, R, -130, R], CASE, 4); });
}
function dessinerEspace() {
  const E = pilote.espace, g = pilote.objets.espace, D = DEMI_EPAISSEUR;
  vider(g); g.visible = E.afficher;
  if (!E.cellules.length) return;
  const { aires, traits } = contourEspace(), t = [], bords = [];
  const tri = (...l) => { for (const v of l) t.push(v.x, v.y, v.z); };
  for (const a of aires) for (const z of [-D, D]) for (let i = 2; i < a.length; i++) tri(vers3D(...a[0], z), vers3D(...a[i - 1], z), vers3D(...a[i], z));
  for (const [a, b] of traits) {
    const [a0, a1, b0, b1] = [vers3D(...a, -D), vers3D(...a, D), vers3D(...b, -D), vers3D(...b, D)];
    tri(a0, b0, b1, a0, b1, a1); bords.push(a0, b0, a1, b1);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(t, 3));
  g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })));
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(bords), new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.7 })));
}
function basculerEspace() {
  const E = pilote.espace;
  E.afficher = !E.afficher; pilote.objets.espace.visible = E.afficher;
  el("btn-espace").classList.toggle("active", E.afficher);
  demander2D();
}

// ------------------------------------------------------------ tableaux et courbe
function updateArmStatePanel() {
  const q = pilote.mesure || pilote.q, e = serveurPret() ? pilote.etat : null;
  AXES.forEach((k, i) => {
    el("cmd-" + k).textContent = pilote.q[i].toFixed(1) + "°";
    const m = el("meas-" + k); m.textContent = q[i].toFixed(1) + "°"; m.classList.toggle("delta-warn", Math.abs(q[i] - pilote.q[i]) > 2);
  });
  const L = pilote.plan;
  let etape = null, prog = 0;
  if (e && e.mouvement) { etape = e.etape || "Pilotage en direct"; prog = e.progression ?? 0; }
  else if (L && !serveurPret()) {
    const total = L.etapes.reduce((s, x) => s + x.pts.length, 0), fait = L.etapes.slice(0, L.i).reduce((s, x) => s + x.pts.length, 0) + L.k;
    etape = L.etapes[L.i].nom; prog = fait / total;
  }
  el("arm-etape").textContent = etape || "À l'arrêt";
  el("arm-prog").style.width = `${(prog * 100).toFixed(1)}%`;
  const age = e && e.reel ? e.age : state.arduino.connected && state.arduino.lastRxAt ? (Date.now() - state.arduino.lastRxAt) / 1000 : null;
  el("arm-rx-age").textContent = brasReel() ? (age === null ? "En attente du retour de la carte…" : `Retour de la carte il y a ${age.toFixed(1)} s`) : "Aucune carte connectée : position simulée.";

  const a = [];
  if (state.mission.estop) a.push([0, "Arrêt d'urgence actif (Espace pour lever)"]);
  if (brasReel() && !(state.arduino.connected ? pilote.usbReference : e && e.reference)) a.push([0, "Homing à faire"]);
  if (!pilote.cible.ok) a.push([0, `Cible : ${pilote.cible.texte}`]);
  if (state.fc1Active) a.push([0, "Capteur FC1 touché"]);
  if (state.fc2Active) a.push([0, "Capteur FC2 touché"]);
  if (!a.length) a.push([1, "Aucune limite active"]);
  const cle = JSON.stringify(a);
  if (cle !== pilote.cleAlertes) {
    pilote.cleAlertes = cle;
    el("arm-alerts-list").innerHTML = a.map(([ok, t]) => `<div class="cdc-item"><span>${echapper(t)}</span><span class="cdc-tag ${ok ? "badge-ok" : "badge-warn"}">${ok ? "OK" : "!"}</span></div>`).join("");
  }
  majFantome(); demander2D(); dessinerCourbe();
}
function dessinerCourbe() {
  const c = el("arm-courbe"), g = c.getContext("2d"), T = couleursTheme(), w = c.width, h = c.height, fin = performance.now() / 1000;
  g.fillStyle = T.fond; g.fillRect(0, 0, w, h);
  const X = t => (w - 36) * (1 - (fin - t) / 12), Y = v => h / 2 - v / 125 * (h / 2 - 8);
  g.strokeStyle = T.grille; g.lineWidth = 1.5; g.fillStyle = T.texte; g.font = "18px 'IBM Plex Mono', monospace";
  for (const v of [-90, 0, 90]) { g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(w, Y(v)); g.stroke(); g.fillText(`${v}°`, 4, Y(v) - 4); }
  ["#2563eb", "#059669"].forEach((col, i) => {
    for (const [cle, alpha, l] of [["c", 0.35, 6], ["q", 1, 3]]) {
      g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = l; g.beginPath();
      pilote.courbe.forEach((p, n) => n ? g.lineTo(X(p.t), Y(p[cle][i])) : g.moveTo(X(p.t), Y(p[cle][i])));
      g.stroke();
    }
  });
  g.globalAlpha = 1;
  // Nom de chaque courbe à droite, écarté des autres pour rester lisible
  const fins = ["θ₁", "θ₄"].map((n, i) => ({ n, y: Y((pilote.mesure || pilote.q)[i]) })).sort((a, b) => a.y - b.y);
  fins.forEach((f, i) => { if (i) f.y = Math.max(f.y, fins[i - 1].y + 22); });
  g.fillStyle = T.encre; g.font = "600 20px Roboto, sans-serif"; g.textAlign = "right";
  fins.forEach(f => g.fillText(f.n, w - 6, clamp(f.y - 6, 18, h - 6)));
  g.textAlign = "left";
}

// ------------------------------------------------------------ montage, entrée et sortie du module
function setArmContext(ctx) {
  if (enMouvement()) return annoncer("Arrêtez le bras avant de changer le montage.", true);
  state.armContext = ctx;
  el("btn-ctx-bench").classList.toggle("active", ctx === "bench");
  el("btn-ctx-rover").classList.toggle("active", ctx === "rover");
  syncRoverMountPosition(); syncOverlays(); appliquerGeometrie(); majVue();
}
// ------------------------------------------------------------ cotes du prototype
/* Le contrôle du bras utilise les cotes du bras réalisé ; les autres modules gardent celles de l'étude. */
const prototypeActif = () => !!state.paramsEtude;
/* Sur le prototype, h0 se mesure comme en vrai : la hauteur des cales en bois sous les moteurs.
   L'axe des moteurs est plus haut de 26 mm : plaque de 5 mm et demi-moteur NEMA 17 de 21 mm. */
const sousAxe = () => prototypeActif() ? 26 : 0;
function afficherDimensions() {
  const h = el("p-h0"), n = el("note-h0"), loin = state.capteursLoin || [], proto = prototypeActif();
  [h.min, h.max] = proto ? [10, 100] : [35, 180];
  for (const k of ["L1", "L2", "L3", "a"]) el("p-" + k).value = state.params[k];
  h.value = +(state.params.h0 - sousAxe()).toFixed(1);
  n.hidden = !proto; n.classList.toggle("c-err", loin.length > 0);
  n.textContent = loin.length ? `Le bras ne peut pas toucher ${loin.join(" et ")} avec ces dimensions : homing impossible.` : "h₀ : hauteur des cales sous les moteurs";
}
function cotesPrototype() {
  const c = { ...PROTOTYPE };
  try { const l = JSON.parse(Reglages.lire(CLE_PROTOTYPE)) || {}; for (const k of ["L1", "L2", "a"]) if (Number.isFinite(l[k])) c[k] = clamp(l[k], +el("p-" + k).min, +el("p-" + k).max); if (Number.isFinite(l.cale)) c.h0 = clamp(l.cale, 10, 100) + 26; } catch (e) {}
  return c;
}
function garderPrototype() { const { L1, L2, a, h0 } = state.params; Reglages.ecrire(CLE_PROTOTYPE, JSON.stringify({ L1, L2, a, cale: h0 - 26 })); }
function choisirDimensions(prototype) {
  if (prototype === prototypeActif()) return;
  if (prototype) {
    state.poseEtude = [state.t1, state.t4, state.t3]; state.paramsEtude = state.params;
    state.params = { ...state.params, ...cotesPrototype() };
  } else { state.params = state.paramsEtude; state.paramsEtude = null; [state.t1, state.t4, state.t3] = state.poseEtude; }
  el("champ-L3").hidden = prototype;
  el("titre-dims").textContent = prototype ? "Dimensions du prototype (mm)" : "Dimensions du bras (mm)";
  rebuildMechanicalAssembly(); afficherDimensions();
}
/** À appeler quand les dimensions ou le montage changent. */
function appliquerGeometrie() {
  if (!serveurPret() && !state.arduino.connected && refus(pilote.q)) pilote.q = [...poseDepart(), pilote.q[3]];
  if (refus(pilote.cmd)) pilote.cmd = [...pilote.q];
  pilote.cible = { ok: true, texte: "" };
  for (const [id, v] of [["sl-t1", { min: state.params.t1Min.toFixed(1) }], ["sl-t4", { max: state.params.t4Max.toFixed(1) }]]) Object.assign(el(id), v);
  envoyerConfiguration(); rafraichirCommande(); afficherPosition();
}
function entrerPilotage() {
  pilote.objets.groupe.visible = true;
  updatePhysicalStopAngles(); appliquerGeometrie(); listerPoints(); majLiaison(); majCamera();
  // « Enregistrer et connecter » dans Configuration demande la connexion une fois
  let demande = false;
  try { demande = sessionStorage.getItem("eguard_connecter") === "1"; sessionStorage.removeItem("eguard_connecter"); } catch (e) {}
  if (pilote.portAuto === undefined) pilote.portAuto = demande || Reglages.valeurs.autoServeur;
  if (demande || Reglages.valeurs.autoServeur) ouvrirServeur(demande);
}
function quitterPilotage() {
  if (!pilote.objets.groupe || !pilote.objets.groupe.visible) return;
  if (enMouvement()) stopArmMotion();
  pilote.objets.groupe.visible = false; majCamera();
}
function initPilotage() { initScene(); pilote.objets.groupe.visible = false; chargerPoints(); }
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !Reglages.valeurs.arretCache || !brasReel()) return;
  // En USB direct, la page ne sait pas si une prise d'origine est en cours : elle envoie toujours l'arrêt
  if (enMouvement() || state.arduino.connected) { const bouge = enMouvement(); stopArmMotion(); if (bouge) annoncer("Onglet caché : le bras a été arrêté.", true); }
});
window.addEventListener("pagehide", () => { if (state.arduino.connected) ecrireUsb("STOP"); });
