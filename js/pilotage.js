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
const PINCE = { min: 10, max: 26 };
const VMAX = [60, 60, 90, 40], AMAX = [150, 150, 300, 200], PAS_T = 0.02;
const AXES = ["t1", "t4", "t3", "g"];

const pilote = {
  q: [10, -22, -22, 18],        // consigne exécutée (hors serveur)
  mesure: null,                 // dernière position mesurée par la carte
  cmd: [10, -22, -22, 18],      // réglage en cours dans l'interface (bras fantôme)
  phiAuto: true,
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
function resoudre(xm, ym, phi) {
  const r = mgi3DDL(xm, ym, rad(phi), state.params);
  if (!r.ok) return { msg: "Point hors de portée du bras" };
  const q = [deg(r.t1), deg(r.t4), deg(r.t3)], msg = refus(q);
  return msg ? { msg } : { q };
}
/** Meilleure orientation de pince pour un point : la plus proche de l'horizontale. */
function resoudreAuto(xm, ym) {
  let premier = null;
  for (const phi of [90, 100, 80, 110, 70, 120, 60, 130, 50, 140, 40, 150, 160, 170, 180, 30, 20, 10, 0]) {
    const r = resoudre(xm, ym, phi);
    if (r.q) return { q: r.q, phi };
    premier = premier || r;
  }
  return premier;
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
  const d = pointsDe(q0), x0 = d.M.x, y0 = d.M.y, phi0 = deg(d.phi), phi = p.phi ?? phi0, g = p.pince ?? q0[3];
  const pose = s => {
    const r = resoudre(x0 + (p.xm - x0) * s, y0 + (p.ym - y0) * s, phi0 + (phi - phi0) * s);
    if (r.msg) throw new Error(r.msg);
    return [...r.q, q0[3] + (g - q0[3]) * s];
  };
  const L = Math.hypot(p.xm - x0, p.ym - y0), nc = Math.ceil(L / 3);
  for (let i = 1; i <= nc; i++) pose(i / nc);
  let duree = Math.max(PAS_T, 1.875 * L / (v * f), 1.875 * Math.abs(phi - phi0) / (VMAX[2] * f), 1.875 * Math.abs(g - q0[3]) / (VMAX[3] * f)), pts = [];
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
function planAller(q0, p, f) {
  const r = p.phi === null || p.phi === undefined ? resoudreAuto(p.xm, p.ym) : { ...resoudre(p.xm, p.ym, p.phi), phi: p.phi };
  if (!r.q) throw new Error(r.msg);
  const but = [...r.q, p.pince ?? q0[3]], relais = [10, -22, -22, q0[3]];
  let erreur;
  for (const essai of [() => planArticulaire(q0, but, f), () => planLineaire(q0, { ...p, phi: r.phi }, f, 120),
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
function fermerServeur() {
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
    pilote.liaison = "ok"; pilote.config = ""; pilote.recaler = true;
    envoyerConfiguration();
    if (state.mission.estop) envoyer({ type: "urgence", active: true });
    envoyer({ type: "ports" });
    majLiaison(); noter("rx", "Serveur Python connecté");
  };
  ws.onmessage = e => { if (pilote.ws === ws) recevoir(JSON.parse(e.data)); };
  ws.onclose = () => {
    if (pilote.ws !== ws) return;
    const etait = pilote.liaison;
    fermerServeur();
    if (etait === "ok") annoncer("Connexion au serveur perdue : le bras a été arrêté.", true);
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
  } else if (m.type === "point") {
    choisirCible(m.xm, m.ym);
    const libre = Math.abs(m.zm) <= 8;
    annoncer(`Point visé : ym = ${m.ym.toFixed(0)} mm, écart latéral ${m.zm.toFixed(0)} mm` + (libre ? "" : ". Hors du plan du bras : décalez le rover."), !libre);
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
  const pill = el("btn-arduino-conn");
  pill.classList.toggle("connected", reel);
  el("arduino-dot").textContent = reel || pret ? "●" : "○";
  el("arduino-label").textContent = reel ? "Arduino connecté" : pret ? "Serveur · bras virtuel" : "Simulation locale";
  const mb = el("arm-meas-badge");
  mb.className = "badge " + (reel ? "badge-ok" : "badge-warn");
  mb.textContent = reel ? "ARDUINO" : "VIRTUEL";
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
    pilote.usbReference = false; pilote.direct = false; majDirect();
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
  for (const m of ligne.matchAll(/\b(T1|T4|T3|G|R):([-+]?\d+(?:\.\d+)?)/g)) c[m[1]] = parseFloat(m[2]);
  if ("T1" in c && "T4" in c && "T3" in c) {
    pilote.mesure = [c.T1, c.T4, c.T3, c.G ?? pilote.q[3]]; state.arduino.lastRxAt = Date.now();
    const ref = c.R !== undefined ? c.R === 1 : true;
    if (ref !== pilote.usbReference) { pilote.usbReference = ref; if (ref) { pilote.q = [...pilote.mesure]; pilote.cmd = [...pilote.mesure]; rafraichirCommande(); } majLiaison(); }
    afficherPosition();
  } else noter(ligne.startsWith("ERR") ? "err" : "rx", ligne);
}
function ecrireUsb(ligne) {
  const w = state.arduino.writer;
  if (state.arduino.connected && w) w.write(new TextEncoder().encode(ligne + "\n")).catch(e => noter("err", `Envoi USB : ${e.message}`));
}

// ------------------------------------------------------------ mouvement local
function arreterLocal() { pilote.plan = null; }
function lancerLocal(construire, boucle = false) {
  if (state.mission.estop) return annoncer("Arrêt d'urgence actif : levez-le avant de commander le bras.", true);
  if (state.arduino.connected && !pilote.usbReference) return annoncer("Faites d'abord la prise d'origine.", true);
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
  const fc = serveurPret() && pilote.etat ? pilote.etat.fc : (q[0] <= state.params.t1Min + 0.3 ? 1 : 0) | (q[1] >= state.params.t4Max - 0.3 ? 2 : 0);
  state.fc1Active = !!(fc & 1); state.fc2Active = !!(fc & 2);
  if (Math.abs(q[3] - state.gripperHalfGap) > 0.05) setGripperJawHalfGap(clamp(q[3], 8, 28));
  updateUI();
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
  pilote.vitesse = clamp(parseFloat(v) || 60, 5, 100);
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
  AXES.slice(0, 3).forEach((k, i) => poser(k, pilote.cmd[i]));
  poser("grip", pilote.cmd[3], 0); poser("grip2", pilote.cmd[3], 0);
  if (pilote.cible.ok) { poser("xm", p.M.x, 0); poser("ym", p.M.y, 0); poser("phi", deg(p.phi), 0); }
  state.target.xm = p.M.x; state.target.ym = p.M.y; state.target.phi = p.phi;
  const t = el("cible-etat");
  t.textContent = pilote.cible.ok ? "● Atteignable" : `▲ ${pilote.cible.texte}`;
  t.className = "cible-etat " + (pilote.cible.ok ? "c-ok" : "c-err");
  el("btn-aller").disabled = !pilote.cible.ok;
  majFantome(); tracerTrajet(); demanderEspace(); updateArmPose3D(); dessinerVue2D();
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
  const q = [deg(l.t1), deg(l.t4), deg(l.t3), essai[3]];
  pilote.cible = { ok: !refus(q), texte: refus(q) || "" };
  if (pilote.cible.ok) pilote.cmd = q;
  pilote.cible.ok = true; rafraichirCommande(); suivreCommande();
}
function onGripperInput(val) {
  pilote.cmd[3] = clamp(parseFloat(val) || 18, PINCE.min, PINCE.max);
  rafraichirCommande(); suivreCommande();
}
function onTargetInput(axe, val) {
  const v = parseFloat(val); if (Number.isNaN(v)) return;
  for (const pre of ["sl-", "num-"]) if (document.activeElement !== el(pre + axe)) el(pre + axe).value = v;
  if (axe === "phi") { pilote.phiAuto = false; el("chk-phi").checked = false; }
  viser(+el("num-xm").value, +el("num-ym").value, pilote.phiAuto ? null : +el("num-phi").value);
}
function reglerPhiAuto(auto) { pilote.phiAuto = auto; viser(+el("num-xm").value, +el("num-ym").value, auto ? null : +el("num-phi").value); }
function viser(xm, ym, phi) {
  const r = phi === null ? resoudreAuto(xm, ym) : resoudre(xm, ym, phi);
  pilote.cible = r.q ? { ok: true, texte: "" } : { ok: false, texte: r.msg };
  if (r.q) pilote.cmd = [...r.q, pilote.cmd[3]];
  rafraichirCommande(); suivreCommande();
}
function choisirCible(xm, ym) {
  for (const [k, v] of [["xm", xm], ["ym", ym]]) { el("sl-" + k).value = v; el("num-" + k).value = Math.round(v); }
  const direct = pilote.direct; pilote.direct = direct && !brasReel();
  viser(xm, ym, pilote.phiAuto ? null : +el("num-phi").value);
  pilote.direct = direct;
}
function allerAuPoint() {
  const p = { xm: +el("num-xm").value, ym: +el("num-ym").value, phi: pilote.phiAuto ? null : +el("num-phi").value, pince: pilote.cmd[3] };
  if (serveurPret()) envoyer({ type: "aller", ...p });
  else lancerLocal((q, f) => [{ nom: "Déplacement", pts: planAller(q, p, f) }]);
  noter("tx", `Aller en xm=${p.xm}, ym=${p.ym}${p.phi === null ? "" : `, φ=${p.phi}°`}`);
}
function executerArticulations(q = pilote.cmd) {
  const [t1, t4, t3, pince] = q;
  if (serveurPret()) envoyer({ type: "articulations", t1, t4, t3, pince });
  else lancerLocal((q0, f) => {
    const relais = [10, -22, -22, q0[3]];
    try { return [{ nom: "Déplacement", pts: planArticulaire(q0, q, f) }]; }
    catch (e) { return [{ nom: "Dégagement", pts: planArticulaire(q0, relais, f) }, { nom: "Déplacement", pts: planArticulaire(relais, q, f) }]; }
  });
  noter("tx", `θ₁=${t1.toFixed(1)}° θ₄=${t4.toFixed(1)}° θ₃=${t3.toFixed(1)}° pince=${pince.toFixed(0)} mm`);
}
function applyArmPreset(nom) {
  let q = [10, -22, -22];
  if (nom === "folded") {
    const f = getArmFoldedAngles(); q = [deg(f.t1), deg(f.t4), deg(f.t3)];
    if (refus(q)) return annoncer("La pose repliée n'est pas atteignable avec ce montage.", true);
  }
  pilote.cmd = [...q, pilote.cmd[3]]; pilote.cible = { ok: true, texte: "" };
  rafraichirCommande(); executerArticulations();
}
function homeArmToLimitSwitches() {
  if (serveurPret()) return envoyer({ type: "origine" });
  const p = state.params, but = [p.t1Min, p.t4Max, 0];
  if (state.arduino.connected) {
    if (state.mission.estop) return annoncer("Arrêt d'urgence actif.", true);
    arreterLocal(); ecrireUsb(`HOME T1=${but[0].toFixed(2)} T4=${but[1].toFixed(2)}`); return noter("tx", "Prise d'origine");
  }
  pilote.cmd = [...but, pilote.cmd[3]]; pilote.cible = { ok: true, texte: "" };
  rafraichirCommande(); executerArticulations();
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
    if (Array.isArray(l)) pilote.points = l.filter(p => p && Number.isFinite(p.xm) && Number.isFinite(p.ym)).slice(0, 100);
  } catch (e) {}
}
function ajouterPoint(p) {
  if (pilote.points.length >= 100) return annoncer("Un trajet est limité à 100 points.", true);
  pilote.points.push({ xm: Math.round(p.xm), ym: Math.round(p.ym), phi: p.phi ?? null, pince: Math.round(p.pince ?? pilote.cmd[3]), pause: 0 });
  listerPoints();
}
function ajouterPositionActuelle() {
  const q = pilote.mesure || pilote.q, p = pointsDe(q);
  ajouterPoint({ xm: p.M.x, ym: p.M.y, phi: clamp(Math.round(deg(p.phi)), 0, 180), pince: q[3] });
}
/** Carré le plus grand possible, pince horizontale, au plus près de la position actuelle. */
function exempleTrajet() {
  calculerEspace();
  const M = pointsDe(pilote.q).M, libre = (x, y) => !resoudre(x, y, 90).msg;
  const centres = [...pilote.espace.cellules].sort((a, b) => Math.hypot(a.x - M.x, a.y - M.y) - Math.hypot(b.x - M.x, b.y - M.y));
  for (const c of [80, 60, 40, 20]) {
    const carre = centres.find(o => { for (let k = -c / 2; k <= c / 2; k += 5) if (![-c / 2, c / 2].every(b => libre(o.x + b, o.y + k) && libre(o.x + k, o.y + b))) return false; return true; });
    if (!carre) continue;
    pilote.points = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => ({ xm: carre.x + a * c / 2, ym: carre.y + b * c / 2, phi: 90, pince: 18, pause: 0 }));
    return listerPoints();
  }
  annoncer("Aucun carré possible avec ces dimensions.", true);
}
function viderPoints() { if (!pilote.points.length || confirm("Effacer tous les points du trajet ?")) { pilote.points = []; listerPoints(); } }
function modifierPoint(i, champ, val) {
  const v = val === "" && champ === "phi" ? null : parseFloat(val);
  if (Number.isNaN(v)) return listerPoints();
  const bornes = { xm: [-400, 800], ym: [-200, 900], phi: [0, 180], pince: [PINCE.min, PINCE.max], pause: [0, 30] }[champ];
  pilote.points[i][champ] = v === null ? null : clamp(v, ...bornes);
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
  el("liste-points").innerHTML = pilote.points.length ? `<table class="points"><thead><tr><th>#</th><th>x<sub>M</sub></th><th>y<sub>M</sub></th><th>φ°</th><th>Pince</th><th>Pause</th><th></th></tr></thead><tbody>` +
    pilote.points.map((p, i) => `<tr id="pt-${i}"><td>${i + 1}</td><td>${champ(p, i, "xm")}</td><td>${champ(p, i, "ym")}</td><td>${champ(p, i, "phi", "auto")}</td><td>${champ(p, i, "pince")}</td><td>${champ(p, i, "pause")}</td><td class="pt-act"><button title="Monter" aria-label="Monter" onclick="deplacerPoint(${i},-1)">↑</button><button title="Supprimer" aria-label="Supprimer" onclick="pilote.points.splice(${i},1);listerPoints()">✕</button></td></tr>`).join("") + "</tbody></table>"
    : `<div class="diag" style="margin:0 0 8px;">Cliquez dans la vue 2D pour placer des points, ou ajoutez la position actuelle du bras.</div>`;
  tracerTrajet(); dessinerVue2D();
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
function saisirObjet(n) {
  const m = { type: "saisir", objet: n, diametre: +el("cam-diametre").value || 30, plan: +el("cam-plan").value || 0 };
  if (el("chk-depot").checked) m.depot = { xm: +el("depot-xm").value, ym: +el("depot-ym").value };
  envoyer(m);
}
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
      const portee = resoudreAuto(xm, o.ym).q, decale = Math.abs(o.zm) > 8;
      const note = decale ? `Décaler le rover de ${Math.abs(o.zm).toFixed(0)} mm vers la ${o.zm > 0 ? "droite" : "gauche"}` : portee ? "À portée" : "Hors de portée";
      return `<div class="cdc-item"><span><b>Objet ${o.n}</b> · y<sub>M</sub> ${o.ym.toFixed(0)} · z ${o.zm >= 0 ? "+" : ""}${o.zm.toFixed(0)} mm<br><small class="${decale || !portee ? "c-warn" : "c-ok"}">${note}</small></span><button class="btn btn-sm motion-ctrl" ${decale || !portee ? "disabled" : ""} onclick="saisirObjet(${o.n})">Saisir</button></div>`;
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
  O.fantome.geometry = new THREE.BufferGeometry().setFromPoints([vers3D(0, 0, 20), vers3D(p.A.x, p.A.y, 20), vers3D(p.B.x, p.B.y, 20), vers3D(p.M.x, p.M.y, 20)]);
  O.bout.position.copy(vers3D(p.M.x, p.M.y, 0));
  O.fantome.visible = O.bout.visible = Math.max(...q.slice(0, 3).map((v, i) => Math.abs(v - pilote.cmd[i]))) > 1.2 && pilote.onglet !== "trajet";
}
/** Aperçu : vert si le bras peut suivre, rouge là où il ne peut pas. */
function tracerTrajet() {
  const O = pilote.objets; if (!O.groupe) return;
  vider(O.reperes); pilote.apercu = [];
  const pts = pilote.points, pos = [], col = [];
  O.trajet.visible = O.reperes.visible = pilote.onglet === "trajet" && pts.length > 0;
  if (O.trajet.visible) {
    const sommets = pts.map(p => ({ ...p, r: p.phi === null ? resoudreAuto(p.xm, p.ym) : resoudre(p.xm, p.ym, p.phi) }));
    const paires = sommets.slice(1).map((b, i) => [sommets[i], b]);
    if (pilote.boucle && sommets.length > 1) paires.push([sommets[sommets.length - 1], sommets[0]]);
    for (const [a, b] of paires) {
      const n = Math.max(2, Math.ceil(Math.hypot(b.xm - a.xm, b.ym - a.ym) / 6)), libre = pilote.mode === "articulaire" && a.r.q && b.r.q;
      const pa = a.r.q ? deg(pointsDe([...a.r.q, 0]).phi) : 90, pb = b.phi === null ? pa : b.phi;
      let prec = { x: a.xm, y: a.ym };
      for (let i = 1; i <= n; i++) {
        const s = i / n; let x, y, ok;
        if (libre) { const q = melange(a.r.q, b.r.q, s), m = pointsDe(q).M; x = m.x; y = m.y; ok = !refus(q); }
        else { x = a.xm + (b.xm - a.xm) * s; y = a.ym + (b.ym - a.ym) * s; ok = !resoudre(x, y, pa + (pb - pa) * s).msg; }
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
  const g = pilote.objets.cylindres, h = +el("cam-hauteur").value || 80, r = (+el("cam-diametre").value || 30) / 2;
  vider(g);
  for (const o of objets) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), new THREE.MeshStandardMaterial({ color: Math.abs(o.zm) > 8 ? 0x94a3b8 : 0xf97316, roughness: 0.6 }));
    c.position.copy(vers3D(xm, o.ym, o.zm)); c.castShadow = true; g.add(c);
  }
}

// Espace atteignable : une grille de 10 mm, chaque case testée avec les limites réelles du bras.
// L'épaisseur du volume représente la tolérance latérale de la pince (±8 mm) : le bras est plan.
const CASE = 10, DEMI_EPAISSEUR = 8;
function demanderEspace() {
  if (state.appMode !== "simulation") return;
  clearTimeout(pilote.minuterieEspace);
  pilote.minuterieEspace = setTimeout(calculerEspace, 120);
}
function calculerEspace() {
  const p = state.params, rover = state.armContext === "rover", phi = Math.round(deg(pointsDe(pilote.cmd).phi) / 5) * 5;
  const cleBase = [p.L1, p.L2, p.L3, p.a, p.h0, rover, state.rover.dAv, state.rover.hRover].join();
  const E = pilote.espace;
  if (E.base !== cleBase) {
    E.base = cleBase; E.cle = ""; E.cellules = [];
    const R = p.L1 + p.L2 + p.L3, bas = -(p.h0 + (rover ? state.rover.hRover : 0));
    for (let x = Math.floor(bas / CASE) * CASE; x <= R; x += CASE)
      for (let y = -120; y <= R; y += CASE)
        if (Math.hypot(x, y) <= R && resoudreAuto(x, y).q) E.cellules.push({ x, y, n: 1 });
  }
  if (E.cle === phi) return;
  E.cle = phi;
  for (const c of E.cellules) c.n = resoudre(c.x, c.y, clamp(phi, 0, 180)).q ? 2 : 1;
  E.fond = null;
  dessinerEspace(); dessinerVue2D();
}
function dessinerEspace() {
  const E = pilote.espace, g = pilote.objets.espace, D = DEMI_EPAISSEUR, h = CASE / 2;
  vider(g); g.visible = E.afficher;
  const index = new Map(E.cellules.map(c => [`${c.x},${c.y}`, c]));
  const contour = [];
  for (const n of [1, 2]) {
    const t = [], quad = (a, b, c, d) => { for (const v of [a, b, c, a, c, d]) t.push(v.x, v.y, v.z); };
    for (const c of E.cellules) {
      const [x0, x1, y0, y1] = [c.x - h, c.x + h, c.y - h, c.y + h];
      if (c.n === n) for (const z of [-D, D]) quad(vers3D(x0, y0, z), vers3D(x0, y1, z), vers3D(x1, y1, z), vers3D(x1, y0, z));
      for (const [dx, dy, a, b] of [[CASE, 0, [x1, y0], [x1, y1]], [-CASE, 0, [x0, y0], [x0, y1]], [0, CASE, [x0, y1], [x1, y1]], [0, -CASE, [x0, y0], [x1, y0]]]) {
        if (index.has(`${c.x + dx},${c.y + dy}`)) continue;
        if (c.n === n) quad(vers3D(...a, -D), vers3D(...b, -D), vers3D(...b, D), vers3D(...a, D));
        if (n === 1) contour.push(vers3D(...a, D), vers3D(...b, D), vers3D(...a, -D), vers3D(...b, -D));
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(t, 3));
    g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: n === 2 ? 0x2563eb : 0x22b8cf, transparent: true, opacity: n === 2 ? 0.13 : 0.07, side: THREE.DoubleSide, depthWrite: false })));
  }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(contour), new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.55 })));
}
function basculerEspace() {
  const E = pilote.espace;
  E.afficher = !E.afficher; pilote.objets.espace.visible = E.afficher;
  el("btn-espace").classList.toggle("active", E.afficher);
}

// ------------------------------------------------------------ vue 2D
function repere2D(c) {
  const p = state.params, R = p.L1 + p.L2 + p.L3, bas = p.h0 + (state.armContext === "rover" ? state.rover.hRover : 0) + 25;
  const e = Math.min((c.width - 20) / (R + 140), (c.height - 16) / (R + bas - 40));
  return { e, X: y => 10 + (y + 130) * e, Y: x => c.height - 8 - (x + bas) * e, versYm: px => (px - 10) / e - 130, versXm: py => (c.height - 8 - py) / e - bas, bas };
}
function dessinerVue2D() {
  const c = el("arm-ws-2d"); if (!c || state.appMode !== "simulation") return;
  const g = c.getContext("2d"), k = repere2D(c), T = couleursTheme(), p = state.params, E = pilote.espace;
  if (!E.fond || E.fond.theme !== T.nom || E.fond.width !== c.width) {
    // Fond mis en cache : seul le bras est redessiné à chaque retour de position
    const f = document.createElement("canvas"), h = f.getContext("2d"); f.width = c.width; f.height = c.height; f.theme = T.nom;
    h.fillStyle = T.fond; h.fillRect(0, 0, f.width, f.height);
    for (const q of E.cellules) { h.fillStyle = q.n === 2 ? "rgba(37,99,235,.34)" : "rgba(34,184,207,.22)"; h.fillRect(k.X(q.y - 5), k.Y(q.x + 5), 10 * k.e + 0.5, 10 * k.e + 0.5); }
    h.strokeStyle = T.grille; h.fillStyle = T.texte; h.font = "20px 'IBM Plex Mono', monospace"; h.lineWidth = 1.5;
    for (let m = -100; m <= 900; m += 100) {
      h.beginPath(); h.moveTo(k.X(m), 0); h.lineTo(k.X(m), f.height); h.moveTo(0, k.Y(m)); h.lineTo(f.width, k.Y(m)); h.stroke();
      if (m > 0) { h.fillText(m, k.X(m) + 4, f.height - 12); h.fillText(m, 6, k.Y(m) - 5); }
    }
    h.fillStyle = T.nom === "dark" ? "rgba(148,163,184,.3)" : "rgba(15,23,42,.16)";
    h.fillRect(0, k.Y(-k.bas + 25), f.width, f.height);
    if (state.armContext === "rover") h.fillRect(0, k.Y(-p.h0), k.X(state.rover.dAv), k.Y(-k.bas + 25) - k.Y(-p.h0));
    E.fond = f;
  }
  g.drawImage(E.fond, 0, 0);
  if (pilote.onglet === "trajet") {
    g.lineWidth = 4;
    for (const s of pilote.apercu || []) { g.strokeStyle = s.ok ? "#059669" : "#dc2626"; g.beginPath(); g.moveTo(k.X(s.a.y), k.Y(s.a.x)); g.lineTo(k.X(s.b.y), k.Y(s.b.x)); g.stroke(); }
    g.font = "600 22px Roboto, sans-serif";
    pilote.points.forEach((q, i) => { g.fillStyle = T.encre; g.beginPath(); g.arc(k.X(q.ym), k.Y(q.xm), 7, 0, 7); g.fill(); g.fillText(i + 1, k.X(q.ym) + 11, k.Y(q.xm) - 9); });
  }
  const bras = (q, couleur, l) => {
    const m = pointsDe(q); g.strokeStyle = g.fillStyle = couleur; g.lineWidth = l; g.lineJoin = g.lineCap = "round"; g.beginPath(); g.moveTo(k.X(0), k.Y(0));
    for (const s of [m.A, m.B, m.M]) g.lineTo(k.X(s.y), k.Y(s.x));
    g.stroke(); for (const s of [{ x: 0, y: 0 }, m.A, m.B]) { g.beginPath(); g.arc(k.X(s.y), k.Y(s.x), l * 1.1, 0, 7); g.fill(); }
    return m.M;
  };
  if (pilote.objets.fantome && pilote.objets.fantome.visible) bras(pilote.cmd, "rgba(249,115,22,.75)", 3);
  const M = bras(pilote.mesure || pilote.q, T.encre, 6);
  g.fillStyle = "#dc2626"; g.beginPath(); g.arc(k.X(M.y), k.Y(M.x), 9, 0, 7); g.fill();
}
function cliquerVue2D(e) {
  const c = e.currentTarget, k = repere2D(c), xm = k.versXm(e.offsetY * c.height / c.clientHeight), ym = k.versYm(e.offsetX * c.width / c.clientWidth);
  if (pilote.onglet === "trajet") return ajouterPoint({ xm, ym });
  if (pilote.onglet !== "coord") ouvrirOngletBras("coord");
  choisirCible(Math.round(xm), Math.round(ym));
}

// ------------------------------------------------------------ tableaux et courbe
function updateArmStatePanel() {
  const q = pilote.mesure || pilote.q, e = serveurPret() ? pilote.etat : null;
  const unites = ["°", "°", "°", " mm"];
  AXES.forEach((k, i) => {
    el("cmd-" + k).textContent = pilote.q[i].toFixed(1) + unites[i];
    const m = el("meas-" + k); m.textContent = q[i].toFixed(1) + unites[i]; m.classList.toggle("delta-warn", Math.abs(q[i] - pilote.q[i]) > 2);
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
  if (brasReel() && !(state.arduino.connected ? pilote.usbReference : e && e.reference)) a.push([0, "Prise d'origine à faire"]);
  if (!pilote.cible.ok) a.push([0, `Cible : ${pilote.cible.texte}`]);
  if (state.fc1Active) a.push([0, "Fin de course FC1 atteint"]);
  if (state.fc2Active) a.push([0, "Fin de course FC2 atteint"]);
  if (!a.length) a.push([1, "Aucune limite active"]);
  const cle = JSON.stringify(a);
  if (cle !== pilote.cleAlertes) {
    pilote.cleAlertes = cle;
    el("arm-alerts-list").innerHTML = a.map(([ok, t]) => `<div class="cdc-item"><span>${echapper(t)}</span><span class="cdc-tag ${ok ? "badge-ok" : "badge-warn"}">${ok ? "OK" : "!"}</span></div>`).join("");
  }
  majFantome(); dessinerVue2D(); dessinerCourbe();
}
function dessinerCourbe() {
  const c = el("arm-courbe"), g = c.getContext("2d"), T = couleursTheme(), w = c.width, h = c.height, fin = performance.now() / 1000;
  g.fillStyle = T.fond; g.fillRect(0, 0, w, h);
  const X = t => (w - 36) * (1 - (fin - t) / 12), Y = v => h / 2 - v / 125 * (h / 2 - 8);
  g.strokeStyle = T.grille; g.lineWidth = 1.5; g.fillStyle = T.texte; g.font = "18px 'IBM Plex Mono', monospace";
  for (const v of [-90, 0, 90]) { g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(w, Y(v)); g.stroke(); g.fillText(`${v}°`, 4, Y(v) - 4); }
  ["#2563eb", "#059669", "#d97706"].forEach((col, i) => {
    for (const [cle, alpha, l] of [["c", 0.35, 6], ["q", 1, 3]]) {
      g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = l; g.beginPath();
      pilote.courbe.forEach((p, n) => n ? g.lineTo(X(p.t), Y(p[cle][i])) : g.moveTo(X(p.t), Y(p[cle][i])));
      g.stroke();
    }
  });
  g.globalAlpha = 1;
  // Nom de chaque courbe à droite, écarté des autres pour rester lisible
  const fins = ["θ₁", "θ₄", "θ₃"].map((n, i) => ({ n, y: Y((pilote.mesure || pilote.q)[i]) })).sort((a, b) => a.y - b.y);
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
  syncRoverMountPosition(); syncOverlays(); appliquerGeometrie();
}
/** À appeler quand les dimensions ou le montage changent. */
function appliquerGeometrie() {
  pilote.espace.fond = null;
  if (!serveurPret() && !state.arduino.connected && refus(pilote.q)) pilote.q = [10, -22, -22, pilote.q[3]];
  if (refus(pilote.cmd)) pilote.cmd = [...pilote.q];
  pilote.cible = { ok: true, texte: "" };
  for (const [id, v] of [["sl-t1", { min: state.params.t1Min.toFixed(1) }], ["sl-t4", { max: state.params.t4Max.toFixed(1) }]]) Object.assign(el(id), v);
  envoyerConfiguration(); rafraichirCommande(); afficherPosition();
}
function entrerPilotage() {
  pilote.objets.groupe.visible = true;
  updatePhysicalStopAngles(); appliquerGeometrie(); listerPoints(); majLiaison(); majCamera();
  if (["127.0.0.1", "localhost"].includes(location.hostname)) ouvrirServeur();
}
function quitterPilotage() {
  if (!pilote.objets.groupe || !pilote.objets.groupe.visible) return;
  if (enMouvement()) stopArmMotion();
  pilote.objets.groupe.visible = false; majCamera();
  setGripperJawHalfGap(18);
}
function initPilotage() { initScene(); pilote.objets.groupe.visible = false; chargerPoints(); }
window.addEventListener("pagehide", () => { if (state.arduino.connected) ecrireUsb("STOP"); });
