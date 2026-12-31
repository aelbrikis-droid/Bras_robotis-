"use strict";
/* Apparence, navigation, graphique de stabilité, journal et sauvegarde automatique.
   Chargé avant le script principal de simulateur_3d.html. */
const TITRES = { tipping: "Étude de basculement", prediction: "Dimensionnement du bras", mission: "Mission & suspension", simulation: "Contrôle du bras", history: "Historique & rapports" };

// ------------------------------------------------------------ mode clair / sombre
function couleursTheme() {
  return document.documentElement.dataset.theme === "dark"
    ? { nom: "dark", fond: "#0f1829", grille: "#26344f", texte: "#9eabc3", encre: "#e8eefc" }
    : { nom: "light", fond: "#ffffff", grille: "#e3e9f3", texte: "#56637d", encre: "#14213d" };
}
function afficherTheme() {
  const sombre = document.documentElement.dataset.theme === "dark";
  document.getElementById("theme-icon").textContent = sombre ? "☀️" : "🌙";
  document.getElementById("theme-label").textContent = sombre ? "Mode Clair" : "Mode Sombre";
}
function reglerTheme(theme) {
  Reglages.changerTheme(theme);
  afficherTheme(); demander2D();
  if (state.appMode === "simulation") updateArmStatePanel(); else { updateTippingStudy(); recomputePredictionWorkspace(); }
}
const basculerTheme = () => reglerTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");

// ------------------------------------------------------------ navigation
function ouvrirModules(ouvert = document.getElementById("menu-modules").hidden) {
  document.getElementById("menu-modules").hidden = !ouvert;
  document.getElementById("btn-modules").setAttribute("aria-expanded", ouvert);
  if (ouvert) document.querySelector("#menu-modules .active").focus();
}
function choisirModule(mode) { ouvrirModules(false); if (mode !== state.appMode) setAppMode(mode); }
function moduleVoisin(sens) {
  const m = Object.keys(TITRES);
  choisirModule(m[(m.indexOf(state.appMode) + sens + m.length) % m.length]);
}
function quitter() {
  if (enMouvement()) stopArmMotion();
  window.close();   // souvent refusé par le navigateur : l'écran « À bientôt » s'affiche alors
  document.getElementById("bye").hidden = false;
}
/** Aide ou Configuration. Avec une liaison ouverte, la page s'ouvre à côté pour ne pas la couper. */
function ouvrirPage(page) {
  const adresse = `${page}.html?de=${state.appMode}`;
  memoriserEtude();
  if (pilote.ws || state.arduino.connected) window.open(adresse, "_blank"); else location.href = adresse;
}
const closeModal = id => document.getElementById(id).classList.remove("open");
// ------------------------------------------------------------ réglages de la page Configuration
const QUALITES = { haute: [2, true], moyenne: [1.25, true], basse: [1, false] };
function appliquerReglages() {
  const r = Reglages.valeurs, [finesse, ombres] = QUALITES[r.qualite];
  for (const id of ["sl-vit", "num-vit"]) document.getElementById(id).max = r.vitesseMax;
  reglerVitesse(r.vitesse); reglerVitesseLigne(r.vitesseLigne);
  onRoverSpeedInput(r.vitesseRover); onMissionSpeedInput(r.vitesseAnim);
  state.arduino.baudRate = r.baud;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, finesse));
  renderer.shadowMap.enabled = ombres;
  scene.traverse(o => { for (const m of [o.material].flat()) if (m) m.needsUpdate = true; });
}
/** Dimensions changées dans la page Configuration ouverte à côté : jamais pendant un mouvement. */
function reprendreEtude(attente = false) {
  if (enMouvement()) {
    if (!attente) annoncer("Nouvelles dimensions enregistrées : arrêtez le bras pour les appliquer.", true);
    return setTimeout(reprendreEtude, 1000, true);
  }
  const e = chargerEtude();
  if (!e) return;
  appliquerEtude(e); rebuildMechanicalAssembly(); updateUI(); updateTippingStudy();
}
let etudeLe = lireDateEtude();
function lireDateEtude() { try { return JSON.parse(Reglages.lire(Reglages.CLE)).etudeLe || 0; } catch (e) { return 0; } }
window.addEventListener("storage", e => {
  if (e.key === "eguard_theme") reglerTheme(e.newValue === "dark" ? "dark" : "light");
  if (e.key !== Reglages.CLE) return;
  Reglages.relire(); appliquerReglages();
  const d = lireDateEtude();
  if (d !== etudeLe) { etudeLe = d; reprendreEtude(); }
  annoncer("Réglages mis à jour");
});
// Retour arrière du navigateur : la page gardée en mémoire ne connaît pas les nouveaux réglages
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });

let audio = null, dernierSon = 0;
/** Son court si l'option est active : grave pour une erreur, aigu pour une fin de course. */
function sonner(frequence, duree = 0.16) {
  if (!Reglages.valeurs.sons || performance.now() - dernierSon < 250) return;
  dernierSon = performance.now();
  try {
    audio = audio || new AudioContext(); audio.resume();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.frequency.value = frequence; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + duree);
    o.start(t); o.stop(t + duree);
  } catch (e) {}
}

// ------------------------------------------------------------ rubriques repliables des panneaux
/* data-plie donne les modules où une rubrique est fermée au départ ; le choix de l'utilisateur est gardé. */
const CLE_PLIS = "eguard_plis";
let plis = {};
try { plis = JSON.parse(Reglages.lire(CLE_PLIS)) || {}; } catch (e) {}
const rubriques = () => [...document.querySelectorAll(".sec")].filter(s => s.dataset.modes !== "history" && s.querySelector(":scope > .sec-head"));
function appliquerPlis() {
  rubriques().forEach((s, i) => {
    const ferme = plis[`${state.appMode}:${i}`] ?? (s.dataset.plie || "").split(" ").includes(state.appMode);
    s.classList.toggle("plie", ferme);
    s.querySelector(".sec-title").setAttribute("aria-expanded", !ferme);
  });
}
function basculerPli(s) {
  plis[`${state.appMode}:${rubriques().indexOf(s)}`] = !s.classList.contains("plie");
  Reglages.ecrire(CLE_PLIS, JSON.stringify(plis)); appliquerPlis();
  if (!s.classList.contains("plie")) tracerRubriques();
}
/** Un graphique caché n'est pas dessiné : on le trace à l'ouverture de sa rubrique. */
function tracerRubriques() {
  demander2D();
  if (state.appMode === "tipping") { tracerStabilite(); drawTippingCurve2D(); }
  else if (state.appMode === "prediction") recomputePredictionWorkspace();
  else if (state.appMode === "mission") tracerCharge();
}
function initPlis() {
  for (const s of rubriques()) {
    const tete = s.querySelector(".sec-head"), titre = s.querySelector(".sec-title");
    titre.setAttribute("role", "button"); titre.tabIndex = 0;
    tete.classList.add("pliable");
    tete.onclick = () => basculerPli(s);
    titre.onkeydown = e => { if (e.key === "Enter") basculerPli(s); };   // Espace reste l'arrêt d'urgence
  }
}

// ------------------------------------------------------------ journal des études
function consigner(texte) {
  const j = document.getElementById("journal-etude"), l = document.createElement("div");
  l.className = "log-line";
  l.textContent = `${new Date().toLocaleTimeString("fr-FR", { hour12: false })}  ${texte}`;
  if (j.dataset.vide) { j.textContent = ""; delete j.dataset.vide; }
  j.prepend(l);
  while (j.children.length > 60) j.lastChild.remove();
}

// ------------------------------------------------------------ graphiques
/** Prépare un canvas net (×2) à sa taille affichée. */
function toile(c) {
  const w = c.clientWidth || 280, h = c.clientHeight || 170, g = c.getContext("2d");
  if (c.width !== w * 2 || c.height !== h * 2) { c.width = w * 2; c.height = h * 2; }
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}
const PENTES = Array.from({ length: 46 }, (_, i) => i - 20);
const COURBES = [{ cle: "av", nom: "AV", couleur: "#2563eb" }, { cle: "ar", nom: "AR", couleur: "#d97706" }];
let marges = null;
/** Distance entre le point d'appui de la charge et chaque essieu, selon la pente. Sous 0, le rover bascule. */
function tracerStabilite(survol = null) {
  const c = document.getElementById("graphe-k");
  if (!c || state.appMode !== "tipping" || !c.clientWidth) return;
  const { g, w, h } = toile(c), T = couleursTheme(), G = 32, D = 26, H = 10, B = 32;
  if (survol === null || !marges) {
    const components = getStabilityComponents({ includeObj: false });
    marges = PENTES.map(p => { const s = computeStabilityAnalysis({ components, slopePct: p }); return { p, av: s.margAv, ar: s.margAr }; });
    document.getElementById("table-k").innerHTML = "<tr><th>Pente</th><th>AV (mm)</th><th>AR (mm)</th></tr>" + marges.filter(x => x.p % 5 === 0).map(x => `<tr><td>${x.p} %</td><td>${x.av.toFixed(0)}</td><td>${x.ar.toFixed(0)}</td></tr>`).join("");
  }
  const valeurs = marges.flatMap(x => [x.av, x.ar]), bas = Math.min(-50, Math.floor(Math.min(...valeurs) / 100) * 100), haut = Math.max(100, Math.ceil(Math.max(...valeurs) / 100) * 100);
  const X = p => G + (p + 20) / 45 * (w - G - D), Y = m => h - B - (m - bas) / (haut - bas) * (h - H - B);
  g.font = "11px Roboto, sans-serif"; g.lineWidth = 1;
  for (let m = Math.ceil(bas / 100) * 100; m <= haut; m += 100) { g.strokeStyle = T.grille; g.beginPath(); g.moveTo(G, Y(m)); g.lineTo(w - D, Y(m)); g.stroke(); g.fillStyle = T.texte; g.textAlign = "right"; g.fillText(m, G - 5, Y(m) + 4); }
  g.textAlign = "center";
  for (const p of [-20, -10, 0, 10, 20]) g.fillText(p, X(p), h - B + 14);
  g.fillText("Pente (%)", (G + w - D) / 2, h - 4);
  g.setLineDash([4, 3]); g.strokeStyle = "#dc2626"; g.beginPath(); g.moveTo(G, Y(0)); g.lineTo(w - D, Y(0)); g.stroke(); g.setLineDash([]);
  g.textAlign = "left"; g.fillText("▼ basculement sous 0 mm", G + 5, Y(0) - 5);
  const fin = marges[marges.length - 1];
  for (const s of COURBES) {
    g.strokeStyle = s.couleur; g.lineWidth = 2; g.lineJoin = "round"; g.beginPath();
    marges.forEach((x, i) => i ? g.lineTo(X(x.p), Y(x[s.cle])) : g.moveTo(X(x.p), Y(x[s.cle]))); g.stroke();
    g.fillStyle = T.encre; g.fillText(s.nom, w - D + 5, Y(fin[s.cle]) + 4);
  }
  const reperer = p => {
    const v = marges[clamp(Math.round(p) + 20, 0, marges.length - 1)];
    g.strokeStyle = T.texte; g.lineWidth = 1; g.beginPath(); g.moveTo(X(v.p), H); g.lineTo(X(v.p), h - B); g.stroke();
    for (const s of COURBES) { g.beginPath(); g.arc(X(v.p), Y(v[s.cle]), 4.5, 0, 7); g.fillStyle = s.couleur; g.fill(); g.strokeStyle = T.fond; g.lineWidth = 2; g.stroke(); }
    return v;
  };
  reperer(state.mass.slopePct);
  const b = document.getElementById("bulle-k");
  b.hidden = survol === null;
  if (survol !== null) {
    const v = reperer((survol - G) / (w - G - D) * 45 - 20);
    b.textContent = `${v.p} % : AV ${v.av.toFixed(0)}, AR ${v.ar.toFixed(0)} mm`;
    b.style.left = `${clamp(X(v.p), 80, w - 80)}px`;
  }
}

// ------------------------------------------------------------ sauvegarde automatique de l'étude
const CLE_ETUDE = "eguard_etude";
function etudeCourante() {
  const p = state.paramsEtude || state.params, r = state.rover;   // pas les cotes du prototype
  return {
    params: { L1: p.L1, L2: p.L2, L3: p.L3, a: p.a, h0: p.h0 },
    rover: { dir: r.dir, dAv: r.dAv, zLat: r.zLat, hRover: r.hRover, objD: r.objD, objZPlat: r.objZPlat, objDia: r.objDia, objH: r.objH, phiDeg: Math.round(deg(state.phiSaisie)) },
    tippingPriority: state.tippingPriority, mass: { ...state.mass },
  };
}
/** Une étude lue dans un fichier ou dans le navigateur n'est acceptée que si elle est complète. */
function etudeValide(e) {
  const nombres = (o, cles) => o && cles.every(k => Number.isFinite(o[k]));
  return !!e && nombres(e.params, ["L1", "L2", "L3", "a", "h0"]) && nombres(e.rover, ["dir", "dAv", "zLat", "objD", "objZPlat"]) && nombres(e.mass, ["mRover", "mArm", "slopePct"]);
}
function chargerEtude() {
  try { const e = JSON.parse(localStorage.getItem(CLE_ETUDE)); if (etudeValide(e)) return e; } catch (e) {}
  return null;
}
let derniereEtude = "";
function memoriserEtude() {
  const t = JSON.stringify(etudeCourante());
  if (t === derniereEtude) return;
  derniereEtude = t;
  try { localStorage.setItem(CLE_ETUDE, t); } catch (e) {}
}

// ------------------------------------------------------------ mise en route
function initInterface() {
  afficherTheme(); initPlis();
  Reglages.boutonLangue(document.getElementById("btn-langue"));
  Reglages.avantLangue = () => {
    if (brasReel() && !confirm("Changer de langue recharge la page et coupe la liaison avec le bras. Continuer ?")) return false;
    if (enMouvement()) stopArmMotion();
    return true;
  };
  document.querySelectorAll(".ctrl").forEach(c => c.querySelectorAll("input").forEach(i => i.setAttribute("aria-label", c.querySelector("label").textContent)));
  const curseurs = [...document.querySelectorAll('input[type="range"]')];
  // Partie bleue des curseurs, y compris quand la valeur est changée par le programme
  setInterval(() => curseurs.forEach(s => { const v = `${((s.value - s.min) / (s.max - s.min) * 100).toFixed(1)}%`; if (s.pos !== v) { s.pos = v; s.style.setProperty("--pos", v); } }), 80);
  const k = document.getElementById("graphe-k");
  k.addEventListener("pointermove", e => tracerStabilite(e.offsetX));
  k.addEventListener("pointerleave", () => tracerStabilite());
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#choix-module")) ouvrirModules(false); });
  setInterval(memoriserEtude, 1000);
  window.addEventListener("pagehide", memoriserEtude);
  window.addEventListener("keydown", e => { if (e.key === "Escape") ouvrirModules(false);
    if (["ArrowDown", "ArrowUp"].includes(e.key) && e.target.closest("#menu-modules")) {
      const l = [...document.querySelectorAll("#menu-modules button")];
      l[(l.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : 4)) % 5].focus(); e.preventDefault();
    }
    if (e.key === "Escape") document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open")); });
}
