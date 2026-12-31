"use strict";
/* Ctrl + Maj + P : montre toutes les options une par une, sans texte ; la personne qui présente parle.
   Ctrl + Maj + D : démonstration du bras. Aucune des deux ne change l'étude. */
const presentation = { ouverte: false, etapes: [], i: 0, cible: null, details: [], vue: "3d", demo: null, essai: 0, point: [150, 300] };
document.body.insertAdjacentHTML("beforeend", `<div id="pres-cadre" hidden></div><div id="pres-touches"><button type="button" aria-label="Précédent">‹</button><button type="button" aria-label="Suivant">›</button><button type="button" aria-label="Fermer">✕</button></div>`);
document.querySelectorAll("#pres-touches button").forEach((b, i) => { b.onclick = [() => avancerPresentation(-1), () => avancerPresentation(1), () => fermerPresentation()][i]; });

// ------------------------------------------------------------ visite des options
/** Étapes d'un module : { module, cible, action }. Les rubriques sont lues dans la page : une nouvelle rubrique est montrée d'office. */
function etapesModule(module, premier) {
  const e = [], ajouter = (cible, action) => { if (cible) e.push({ module, cible, action }); };
  const visible = o => { const m = o.closest("[data-modes]"); return !m || m.dataset.modes.split(" ").includes(module); };
  const vue3d = document.getElementById("viewport-wrap"), rubriques = racine => [...document.querySelectorAll(`${racine} .sec`)].filter(visible);
  if (premier) document.querySelectorAll("#topbar .nav-top").forEach(b => ajouter(b));
  ajouter(document.getElementById("choix-module"));
  if (module === "mission") ajouter(document.getElementById("hud-mission"));
  for (const s of rubriques("#panneau")) {
    if (s.querySelector("#tab-coord")) for (const o of ["coord", "joint", "trajet", "camera"]) ajouter(s, () => ouvrirOngletBras(o));
    else ajouter(s);
  }
  for (const s of rubriques("#sidebar")) if (!s.closest("#tip-panel-results")) ajouter(s, module === "tipping" ? () => setTippingSubTab("params") : null);
  if (module === "tipping") {
    const r = document.getElementById("tip-panel-results"), l = [...r.querySelectorAll(".sec")];
    for (const s of l.length ? l : [r]) ajouter(s, () => setTippingSubTab("results"));
  }
  ajouter(document.getElementById("viewport-tools"));
  if (premier) for (const v of ["iso", "profil", "front", "top"]) ajouter(vue3d, () => setCameraPreset(v));
  if (module === "simulation") ajouter(vue3d, voirCircuit);
  if (visible(document.getElementById("choix-vue"))) { ajouter(document.getElementById("choix-vue")); ajouter(vue3d, () => choisirVue("2d")); }
  if (module === "simulation") ajouter(document.getElementById("btn-estop"));
  return e;
}
function basculerPresentation() { presentation.ouverte ? fermerPresentation() : ouvrirPresentation(); }
function ouvrirPresentation() {
  arreterDemo();
  document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open")); ouvrirModules(false);
  Object.assign(presentation, { ouverte: true, vue: vue.mode, etapes: ["tipping", "prediction", "mission", "history", "simulation"].flatMap((m, i) => etapesModule(m, !i)) });
  document.body.classList.add("en-presentation");
  montrerEtape(0); requestAnimationFrame(suivreCadre);
}
function rangerEtape() {
  presentation.details.forEach(d => { d.open = false; }); presentation.details = [];
  appliquerPlis();
}
function fermerPresentation() {
  if (!presentation.ouverte) return;
  presentation.ouverte = false; presentation.cible = null;
  document.getElementById("pres-cadre").hidden = true; document.body.classList.remove("en-presentation");
  rangerEtape(); setTippingSubTab("params"); ouvrirOngletBras("coord");
  if (vue.mode !== presentation.vue) choisirVue(presentation.vue);
}
function montrerEtape(i, sens = 1) {
  const e = presentation.etapes[i], champ = document.activeElement;
  presentation.i = i;
  if (champ && champ !== document.body) champ.blur();
  if (e.module !== state.appMode) setAppMode(e.module);
  rangerEtape();
  if (vue.mode !== "3d") choisirVue("3d");
  if (e.action) e.action();
  if (e.cible.matches(".sec")) {   // tout est déplié pendant l'étape, puis remis comme avant
    e.cible.classList.remove("plie");
    presentation.details = [...e.cible.querySelectorAll("details:not([open])")]; presentation.details.forEach(d => { d.open = true; });
    tracerRubriques();
  }
  if (!e.cible.getBoundingClientRect().width && presentation.etapes[i + sens]) return montrerEtape(i + sens, sens);   // rien à montrer (aucune étude comparée, par exemple)
  presentation.cible = e.cible;
  const c = conteneurDe(e.cible);
  e.cible.scrollIntoView({ block: innerWidth <= 960 || (c && e.cible.offsetHeight > c.clientHeight) ? "start" : "nearest" });
}
/** Panneau qui défile autour de l'élément (la page entière sur téléphone). */
const conteneurDe = o => innerWidth > 960 ? o.closest("#panneau, #sidebar") : null;
function avancerPresentation(sens) {
  const { cible, i, etapes } = presentation;
  if (sens > 0) {   // rubrique plus haute que l'écran : on montre d'abord la suite
    const c = conteneurDe(cible), bas = c ? Math.min(innerHeight, c.getBoundingClientRect().bottom) : innerHeight, reste = cible.getBoundingClientRect().bottom - bas;
    if (reste > 12 && cible.matches(".sec")) { const avant = c ? c.scrollTop : scrollY; (c || window).scrollBy(0, Math.min(reste + 10, (c ? c.clientHeight : innerHeight) - 130)); if ((c ? c.scrollTop : scrollY) > avant + 2) return; }
  }
  if (i + sens >= etapes.length) return fermerPresentation();
  if (i + sens >= 0) montrerEtape(i + sens, sens);
}
/** Le cadre suit l'élément montré, limité à la partie visible de son panneau. */
function suivreCadre() {
  if (!presentation.ouverte) return;
  const r = presentation.cible.getBoundingClientRect(), c = conteneurDe(presentation.cible), p = c ? c.getBoundingClientRect() : { top: 0, bottom: innerHeight };
  const haut = Math.max(r.top - 5, p.top), bas = Math.min(r.bottom + 5, p.bottom), cadre = document.getElementById("pres-cadre");
  cadre.hidden = !r.width || bas <= haut;
  Object.assign(cadre.style, { left: `${Math.max(r.left - 5, 0)}px`, top: `${haut}px`, width: `${Math.min(r.right + 5, innerWidth) - Math.max(r.left - 5, 0)}px`, height: `${bas - haut}px` });
  requestAnimationFrame(suivreCadre);
}

// ------------------------------------------------------------ démonstration du bras
const pres_texte = (fr, en) => Reglages.langue === "en" ? en : fr;
const pres_fin = () => { const p = pilote.points[pilote.points.length - 1]; return [p.xm, p.ym]; };
const pres_mesure = () => serveurPret() && pilote.etat ? pilote.etat.mesure : pilote.mesure || pilote.q;
const pres_ecart = ([x, y]) => { const b = pointsDe(pres_mesure()).B; return Math.hypot(b.x - x, b.y - y); };
const pres_occupe = () => enMouvement() || !!pilote.usbOrigine || !!(serveurPret() && pilote.etat && pilote.etat.origine);
const vueBras = () => { if (vue.mode !== "3d") choisirVue("3d"); placerCamera([5, 275, 620], [170, 165, 0]); };
const DEMO = [
  { vue: voirCircuit, bouger: () => homeArmToLimitSwitches(), arrive: () => state.fc1Active && state.fc2Active },
  { vue: vueBras, bouger: () => { ouvrirOngletBras("coord"); choisirCible(...presentation.point); allerAuPoint(); }, arrive: () => pres_ecart(presentation.point) < 4 },
  { avant: () => exempleTrajet(), bouger: () => { ouvrirOngletBras("trajet"); lancerTrajet(); }, arrive: () => pres_ecart(pres_fin()) < 4 },
  { vue: () => choisirVue("2d"), bouger: () => lancerTrajet(), arrive: () => pres_ecart(pres_fin()) < 4 },
];
function basculerDemo() { presentation.demo ? arreterDemo() : lancerDemo(); }
/** Fin ou interruption : le bras s'arrête ; le trajet, la vitesse et la vue de l'utilisateur sont remis. */
function arreterDemo() {
  const g = presentation.demo; if (!g) return;
  presentation.demo = null; presentation.essai++;
  if (pres_occupe()) stopArmMotion();
  pilote.points = g.points; pilote.boucle = g.boucle; reglerVitesse(g.vitesse); listerPoints();
  if (vue.mode !== g.vue) choisirVue(g.vue);
}
async function lancerDemo() {
  fermerPresentation(); arreterDemo();
  if (state.appMode !== "simulation") setAppMode("simulation");
  const refus = (fr, en) => { arreterDemo(); annoncer(pres_texte(fr, en), true); };
  if (state.mission.estop) return refus("Arrêt d'urgence actif : levez-le avec Espace avant la démonstration.", "Emergency stop active: release it with Space before the demonstration.");
  if (pres_occupe()) stopArmMotion();
  const reel = brasReel();
  if (reel && !confirm(pres_texte("Le vrai bras va bouger pendant toute la démonstration. La zone est-elle dégagée ?", "The real arm will move during the whole demonstration. Is the area clear?"))) return;
  presentation.demo = { points: pilote.points, boucle: pilote.boucle, vitesse: pilote.vitesse, vue: vue.mode };
  const essai = ++presentation.essai, vivant = () => presentation.essai === essai, attendre = ms => new Promise(r => setTimeout(r, ms));
  if (reel) reglerVitesse(Math.min(pilote.vitesse, 30));   // le vrai bras reste lent
  pilote.boucle = false;
  // Point de la démonstration : (150, 300), ou le plus proche si les dimensions ne le permettent pas
  calculerEspace();
  presentation.point = [150, 300];
  if (!resoudre(150, 300).q) { const c = [...pilote.espace.cellules].sort((a, b) => Math.hypot(a.x - 150, a.y - 300) - Math.hypot(b.x - 150, b.y - 300))[0]; if (c) presentation.point = [c.x, c.y]; }
  for (const d of DEMO) {
    if (d.vue) d.vue();
    await attendre(1200); if (!vivant()) return;
    if (d.avant) d.avant();
    if (d.avant && !pilote.points.length) return refus("Démonstration arrêtée : aucun carré possible avec ces dimensions.", "Demonstration stopped: no square fits with these dimensions.");
    if (brasReel() !== reel) return refus("Démonstration arrêtée : la liaison avec le bras a changé.", "Demonstration stopped: the connection with the arm changed.");
    d.bouger();
    // Départ du mouvement, puis arrivée ; un arrêt d'urgence ou un refus termine la démonstration
    for (let t = 0; t < 1500 && !pres_occupe(); t += 50) { await attendre(50); if (!vivant()) return; }
    while (pres_occupe()) { await attendre(80); if (!vivant()) return; }
    for (let t = 0; t < 1500 && !d.arrive(); t += 50) { await attendre(50); if (!vivant()) return; }
    if (state.mission.estop || !d.arrive()) return arreterDemo();   // la page a déjà affiché la raison
    await attendre(1500); if (!vivant()) return;
  }
  arreterDemo();
}

// Flèches ou télécommande (Page suiv. / préc.) pour avancer, Échap pour fermer. Espace reste l'arrêt d'urgence.
window.addEventListener("keydown", e => {
  if (e.ctrlKey || e.altKey || e.metaKey || !(presentation.ouverte || presentation.demo)) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fermerPresentation(); arreterDemo(); return; }
  if (!presentation.ouverte || e.target.closest("input:not([type=range]):not([type=checkbox]), select, textarea")) return;
  if (/^[1-5f]$/i.test(e.key)) e.stopImmediatePropagation();
  else if (["ArrowRight", "ArrowLeft", "PageDown", "PageUp"].includes(e.key)) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) avancerPresentation(/Right|Down/.test(e.key) ? 1 : -1);
  }
}, true);
window.addEventListener("pagehide", arreterDemo);   // page fermée pendant la démonstration : bras arrêté, trajet rendu
try {
  const demande = sessionStorage.getItem("eguard_presentation"); sessionStorage.removeItem("eguard_presentation");
  if (demande) window.addEventListener("load", () => setTimeout(demande === "demo" ? lancerDemo : ouvrirPresentation, 400));
} catch (e) {}
