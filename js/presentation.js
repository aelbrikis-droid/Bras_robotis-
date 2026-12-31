"use strict";
/* Présentation (Ctrl + Maj + P) : visite guidée des options, puis démonstration du bras.
   Les textes sont écrits ici dans les deux langues. La visite ne change aucun réglage de l'étude. */
const VISITE = [
  // module (null = module affiché), élément montré, titre et texte en français, en anglais ; action facultative à l'arrivée
  ["tipping", "#topbar", "Bienvenue dans E-GUARD", "Le bandeau mène à l'accueil, à l'aide et à la configuration. Il change aussi le mode clair ou sombre et la langue.", "Welcome to E-GUARD", "The top bar leads to the home page, help and settings. It also switches light or dark mode and the language."],
  ["tipping", "#choix-module", "Cinq modules", "On passe d'un module à l'autre avec ce menu, les flèches ou les touches 1 à 5.", "Five modules", "Move between modules with this menu, the arrows or keys 1 to 5."],
  ["tipping", "#sl-mrover", "1. Étude de basculement : les masses", "On règle la masse de la maquette et du bras. Le total doit rester sous 12 kg.", "1. Tipping study: masses", "Set the mass of the rover and of the arm. The total must stay under 12 kg."],
  ["tipping", "#sl-slope", "Position du bras et pente", "On choisit le côté et la position du bras, puis la pente. « Optimiser » cherche la meilleure position.", "Arm position and slope", "Choose the side and position of the arm, then the slope. “Optimise” finds the best position."],
  ["tipping", "#graphe-k", "Marges de basculement", "La courbe montre à partir de quelle pente le rover bascule, vers l'avant ou vers l'arrière.", "Tipping margins", "The curve shows the slope at which the rover tips, forward or backward."],
  ["prediction", "#sl-dav", "2. Dimensionnement du bras", "On règle le retrait du bras et l'angle de saisie.", "2. Arm sizing", "Set how far back the arm is mounted and the grasp angle."],
  ["prediction", "#sl-objdia", "L'objet à saisir", "Diamètre, hauteur, distance, au sol ou sur un support. « Simuler saisie » montre le geste.", "The object to grasp", "Diameter, height, distance, on the ground or on a stand. “Simulate” shows the movement."],
  ["prediction", "#cdc-cov", "Zone du cahier des charges", "Le pourcentage indique la part de la zone demandée que le bras atteint. L'optimisation propose des longueurs.", "Specification area", "The percentage is the share of the required area that the arm reaches. The optimiser suggests lengths."],
  ["mission", "#btn-mis-play", "3. Mission", "Le rover monte la rampe, passe l'obstacle, saisit l'objet et le dépose. On peut aussi le conduire au clavier.", "3. Mission", "The rover climbs the ramp, passes the obstacle, grasps the object and drops it. You can also drive it with the keyboard."],
  ["mission", "#btn-test-susp", "Suspension avant", "Le rover passe sur la bosse à vitesse lente puis normale. On peut comparer avec un pivot bloqué.", "Front suspension", "The rover crosses the bump at low then normal speed. You can compare with a locked pivot."],
  ["mission", "#bilan-dyn", "Résultats du test", "Chaque contrôle est vert, orange ou rouge, avec un conseil si besoin.", "Test results", "Each check is green, orange or red, with advice if needed."],
  ["history", "#hist-label-input", "4. Historique et rapports", "On enregistre une étude, on la compare à une autre, on l'exporte et on imprime le bilan du cahier des charges.", "4. History and reports", "Save a study, compare it with another, export it and print the specification report."],
  ["simulation", "#btn-srv", "5. Contrôle du bras : connexion", "Avec le serveur Python ou en USB direct, la page commande le vrai bras. Sans carte, le bras est simulé.", "5. Arm control: connection", "With the Python server or direct USB, the page controls the real arm. Without a board, the arm is simulated."],
  ["simulation", "#btn-homing", "Homing et capteurs", "Le bras va toucher FC1 et FC2 pour connaître sa position. Un capteur touché devient rouge.", "Homing and sensors", "The arm touches FC1 and FC2 to learn its position. A touched sensor turns red."],
  ["simulation", "#panel-coord", "Aller à un point", "On entre une hauteur et une avancée. Un point hors de l'espace de travail est refusé.", "Go to a point", "Enter a height and a reach. A point outside the workspace is refused.", () => ouvrirOngletBras("coord")],
  ["simulation", "#panel-joint", "Commander les angles", "Chaque moteur se règle directement en degrés.", "Control the angles", "Each motor is set directly in degrees.", () => ouvrirOngletBras("joint")],
  ["simulation", "#panel-trajet", "Suivre un trajet", "Le bras passe par une liste de points, en lignes droites ou en direct, une fois ou en boucle.", "Follow a path", "The arm goes through a list of points, in straight lines or direct, once or in a loop.", () => ouvrirOngletBras("trajet")],
  ["simulation", "#panel-camera", "Caméra", "Une caméra calibrée repère un objet coloré et donne sa position au bras. Elle demande le serveur Python.", "Camera", "A calibrated camera finds a coloured object and gives its position to the arm. It needs the Python server.", () => ouvrirOngletBras("camera")],
  ["simulation", "#p-L1", "Dimensions du prototype", "Les longueurs du vrai bras et la hauteur des cales. L'espace de travail est recalculé tout de suite.", "Prototype dimensions", "The lengths of the real arm and the height of the blocks. The workspace is recomputed at once.", () => ouvrirOngletBras("coord")],
  ["simulation", "#barre-bas", "Les vues", "Angles de caméra, étiquettes, espace atteignable, circuit, vue 3D ou 2D, et le bouton STOP.", "The views", "Camera angles, labels, reachable space, circuit, 3D or 2D view, and the STOP button."],
  ["simulation", "#arm-meas-badge", "État du bras", "Angles commandés et mesurés en direct. ARDUINO s'affiche quand le vrai bras est connecté.", "Arm status", "Commanded and measured angles, live. ARDUINO is shown when the real arm is connected."],
  ["simulation", "#table-cablage", "Câblage", "Le branchement de l'Arduino Mega et des deux drivers TB6560, avec la couleur de chaque fil.", "Wiring", "The connections of the Arduino Mega and the two TB6560 drivers, with the colour of each wire."],
];
const DEMO = [
  { fr: ["Homing", "Le bras cherche ses deux capteurs. Ils passent au rouge quand il les touche."], en: ["Homing", "The arm looks for its two sensors. They turn red when it touches them."],
    vue: () => { voirCircuit(); }, bouger: () => homeArmToLimitSwitches(), arrive: () => state.fc1Active && state.fc2Active },
  { fr: ["Aller à un point", "Le bout du bras va au point demandé, sans quitter l'espace de travail."], en: ["Go to a point", "The end of the arm goes to the requested point, without leaving the workspace."],
    vue: () => vueBras(), bouger: () => { ouvrirOngletBras("coord"); choisirCible(...presentation.point); allerAuPoint(); }, arrive: () => pres_ecart(presentation.point) < 4 },
  { fr: ["Suivre un trajet", "Le bras dessine un carré en lignes droites."], en: ["Follow a path", "The arm draws a square in straight lines."],
    bouger: () => { ouvrirOngletBras("trajet"); lancerTrajet(); }, arrive: () => pres_ecart(pres_fin()) < 4 },
  { fr: ["Le même trajet en 2D", "La vue 2D montre les angles θ₁, θ₂ et θ₄ en temps réel."], en: ["The same path in 2D", "The 2D view shows the angles θ₁, θ₂ and θ₄ in real time."],
    vue: () => choisirVue("2d"), bouger: () => lancerTrajet(), arrive: () => pres_ecart(pres_fin()) < 4 },
];
const presentation = { ouverte: false, etape: 0, essai: 0, garde: null, point: [150, 300], cible: null };
const pres_langue = (fr, en) => Reglages.langue === "en" ? en : fr;
const pres_fin = () => { const p = pilote.points[pilote.points.length - 1]; return [p.xm, p.ym]; };
const pres_mesure = () => serveurPret() && pilote.etat ? pilote.etat.mesure : pilote.mesure || pilote.q;
const pres_ecart = ([x, y]) => { const b = pointsDe(pres_mesure()).B; return Math.hypot(b.x - x, b.y - y); };
const pres_occupe = () => enMouvement() || !!pilote.usbOrigine || !!(serveurPret() && pilote.etat && pilote.etat.origine);
const vueBras = () => { if (vue.mode !== "3d") choisirVue("3d"); placerCamera([5, 275, 620], [170, 165, 0]); };

document.body.insertAdjacentHTML("beforeend", `<div id="pres-cadre" hidden></div>
<section id="pres-carte" translate="no" role="dialog" aria-labelledby="pres-titre" aria-describedby="pres-texte" hidden>
  <div class="pres-haut"><span id="pres-compte"></span><button id="pres-fermer" type="button">✕</button></div>
  <h2 id="pres-titre"></h2><p id="pres-texte" aria-live="polite"></p>
  <div class="progres"><div id="pres-prog"></div></div>
  <div id="pres-boutons"></div>
</section>`);
document.getElementById("pres-fermer").onclick = () => fermerPresentation();
document.getElementById("pres-fermer").setAttribute("aria-label", pres_langue("Fermer la présentation", "Close the presentation"));

function afficherCarte(compte, titre, texte, progres, boutons) {
  el("pres-carte").classList.toggle("demo", !presentation.cible);   // démonstration : la carte laisse le bras visible
  el("pres-compte").textContent = compte; el("pres-titre").textContent = titre; el("pres-texte").textContent = texte;
  el("pres-prog").style.width = `${100 * progres}%`;
  el("pres-boutons").replaceChildren(...boutons.map(([nom, action, principal]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = principal ? "btn" : "btn btn-ghost"; b.textContent = nom; b.onclick = action; return b;
  }));
  const p = el("pres-boutons").querySelector(".btn:not(.btn-ghost)"); if (p) p.focus({ preventScroll: true });
}
/** Encadre l'élément montré ; suit le défilement et les changements de taille. */
function suivreCadre() {
  if (!presentation.ouverte) return;
  const c = el("pres-cadre"), r = presentation.cible && presentation.cible.getBoundingClientRect();
  c.hidden = !r || !r.width;
  if (!c.hidden) Object.assign(c.style, { left: `${r.left - 5}px`, top: `${r.top - 5}px`, width: `${r.width + 10}px`, height: `${r.height + 10}px` });
  requestAnimationFrame(suivreCadre);
}
function basculerPresentation() { presentation.ouverte ? fermerPresentation() : ouvrirPresentation(); }
function ouvrirPresentation() {
  document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open")); ouvrirModules(false);
  if (enMouvement()) stopArmMotion();
  Object.assign(presentation, { ouverte: true, garde: { vue: vue.mode, onglet: pilote.onglet } });
  el("pres-carte").hidden = false; document.body.classList.add("en-presentation");
  montrerEtape(0); requestAnimationFrame(suivreCadre);
}
function fermerPresentation() {
  if (!presentation.ouverte) return;
  arreterDemo();
  presentation.ouverte = false; presentation.cible = null;
  el("pres-carte").hidden = el("pres-cadre").hidden = true; document.body.classList.remove("en-presentation");
  appliquerPlis(); ouvrirOngletBras(presentation.garde.onglet || "coord");
  if (vue.mode !== presentation.garde.vue) choisirVue(presentation.garde.vue);
}
function montrerEtape(i) {
  if (i < 0) return;
  if (i >= VISITE.length) return lancerDemo();
  arreterDemo(); presentation.etape = i;
  const [module, cible, titreFr, texteFr, titreEn, texteEn, action] = VISITE[i];
  if (module !== state.appMode) setAppMode(module); else appliquerPlis();
  if (vue.mode !== "3d") choisirVue("3d");
  if (action) action();
  const e = document.querySelector(cible), s = e.closest(".sec");
  if (s) s.classList.remove("plie");
  presentation.cible = /^#(topbar|choix-module|barre-bas)$/.test(cible) ? e : cible.startsWith("#panel-") ? e.parentElement.closest(".sec") || e : s || e;
  presentation.cible.scrollIntoView({ block: innerWidth <= 960 ? "start" : "nearest" });   // téléphone : au-dessus de la carte
  afficherCarte(pres_langue(`Visite ${i + 1} / ${VISITE.length}`, `Tour ${i + 1} / ${VISITE.length}`), pres_langue(titreFr, titreEn), pres_langue(texteFr, texteEn), (i + 1) / VISITE.length, [
    ...(i ? [[pres_langue("Précédent", "Back"), () => montrerEtape(i - 1)]] : []),
    ...(i < VISITE.length - 1 ? [[pres_langue("Démonstration", "Demonstration"), lancerDemo]] : []),
    [i < VISITE.length - 1 ? pres_langue("Suivant", "Next") : pres_langue("Lancer la démonstration", "Start the demonstration"), () => montrerEtape(i + 1), true]]);
}

// ------------------------------------------------------------ démonstration du bras
/** Interrompt la démonstration et rend au client ses points de trajet et sa vitesse. */
function arreterDemo() {
  const g = presentation.demo; if (!g) return;
  presentation.demo = null; presentation.essai++;
  if (pres_occupe()) stopArmMotion();
  pilote.points = g.points; pilote.boucle = g.boucle; reglerVitesse(g.vitesse); listerPoints();
}
function finDemo(titre, texte) {
  arreterDemo();
  afficherCarte(pres_langue("Démonstration", "Demonstration"), titre, texte, 1, [
    [pres_langue("Revoir la visite", "Back to the tour"), () => montrerEtape(0)], [pres_langue("Rejouer", "Play again"), lancerDemo], [pres_langue("Terminer", "Finish"), fermerPresentation, true]]);
}
async function lancerDemo() {
  arreterDemo(); presentation.cible = null;
  if (state.appMode !== "simulation") setAppMode("simulation");
  const arretee = pres_langue("Démonstration arrêtée", "Demonstration stopped");
  if (state.mission.estop) return finDemo(arretee, pres_langue("L'arrêt d'urgence est actif. Levez-le avec Espace, puis rejouez.", "The emergency stop is active. Release it with Space, then play again."));
  const reel = brasReel();
  if (reel && !confirm(pres_langue("Le vrai bras va bouger pendant toute la démonstration. La zone est-elle dégagée ?", "The real arm will move during the whole demonstration. Is the area clear?"))) return finDemo(pres_langue("Démonstration annulée", "Demonstration cancelled"), pres_langue("Le bras n'a pas bougé.", "The arm did not move."));
  presentation.demo = { points: pilote.points, boucle: pilote.boucle, vitesse: pilote.vitesse };
  const essai = ++presentation.essai, vivant = () => presentation.essai === essai, attendre = ms => new Promise(r => setTimeout(r, ms));
  if (reel) reglerVitesse(Math.min(pilote.vitesse, 30));   // le vrai bras reste lent
  pilote.boucle = false;
  // Point de la démonstration : (150, 300), ou le plus proche si les dimensions ne le permettent pas
  calculerEspace();
  presentation.point = [150, 300];
  if (!resoudre(150, 300).q) { const c = [...pilote.espace.cellules].sort((a, b) => Math.hypot(a.x - 150, a.y - 300) - Math.hypot(b.x - 150, b.y - 300))[0]; if (c) presentation.point = [c.x, c.y]; }
  for (const [i, d] of DEMO.entries()) {
    const [titre, texte] = pres_langue(d.fr, d.en);
    afficherCarte(pres_langue(`Démonstration ${i + 1} / ${DEMO.length}`, `Demonstration ${i + 1} / ${DEMO.length}`), titre, texte, (i + 1) / DEMO.length, [[pres_langue("Arrêter", "Stop"), () => finDemo(arretee, pres_langue("Le bras est arrêté.", "The arm is stopped."))]]);
    if (d.vue) d.vue();
    await attendre(1200); if (!vivant()) return;
    if (i === 2) { exempleTrajet(); if (!pilote.points.length) return finDemo(arretee, pres_langue("Aucun carré possible avec ces dimensions.", "No square fits with these dimensions.")); }
    if (brasReel() !== reel) return finDemo(arretee, pres_langue("La liaison avec le bras a changé.", "The connection with the arm changed."));
    d.bouger();
    // Départ du mouvement, puis arrivée ; un arrêt d'urgence ou un refus termine la démonstration
    for (let t = 0; t < 1500 && !pres_occupe(); t += 50) { await attendre(50); if (!vivant()) return; }
    while (pres_occupe()) { await attendre(80); if (!vivant()) return; }
    for (let t = 0; t < 1500 && !d.arrive(); t += 50) { await attendre(50); if (!vivant()) return; }
    if (state.mission.estop || !d.arrive()) return finDemo(arretee, state.mission.estop ? pres_langue("L'arrêt d'urgence est actif. Levez-le avec Espace, puis rejouez.", "The emergency stop is active. Release it with Space, then play again.") : pres_langue("Le bras n'a pas terminé son mouvement. Regardez le message en haut du panneau de gauche.", "The arm did not finish its movement. See the message at the top of the left panel."));
    await attendre(1500); if (!vivant()) return;
  }
  vueBras();
  finDemo(pres_langue("Merci de votre attention", "Thank you"), pres_langue("La démonstration est terminée.", "The demonstration is over."));
}

// En présentation : flèches pour avancer, Échap pour fermer. Espace reste l'arrêt d'urgence.
window.addEventListener("keydown", e => {
  if (!presentation.ouverte || e.ctrlKey || e.altKey || e.metaKey) return;
  const champ = e.target.closest("input, select, textarea");
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); fermerPresentation(); }
  else if (champ) return;
  else if (/^[1-5f]$/i.test(e.key)) e.stopImmediatePropagation();
  else if (["ArrowRight", "ArrowLeft", "PageDown", "PageUp"].includes(e.key)) {   // PageDown / PageUp : télécommande de présentation
    e.preventDefault(); e.stopImmediatePropagation();
    if (!presentation.demo && !e.repeat && presentation.cible) montrerEtape(presentation.etape + (/Right|Down/.test(e.key) ? 1 : -1));
  }
}, true);
try { if (sessionStorage.getItem("eguard_presentation")) { sessionStorage.removeItem("eguard_presentation"); window.addEventListener("load", () => setTimeout(ouvrirPresentation, 400)); } } catch (e) {}
window.addEventListener("pagehide", arreterDemo);   // page fermée pendant la démonstration : bras arrêté, trajet rendu
