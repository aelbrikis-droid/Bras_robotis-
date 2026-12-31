"use strict";
/* Partie simulateur de la visite (voir visite.js). Elle ne change pas l'étude. */
Object.assign(presentation, { details: [], vue: "3d" });

/** Étapes d'un module : { module, cible, action }. Les rubriques sont lues dans la page : une nouvelle rubrique est montrée d'office. */
function etapesModule(module, premier) {
  const e = [], ajouter = (cible, action) => { if (cible) e.push({ module, cible, action }); };
  const visible = o => { const m = o.closest("[data-modes]"); return !m || m.dataset.modes.split(" ").includes(module); };
  const vue3d = document.getElementById("viewport-wrap"), rubriques = racine => [...document.querySelectorAll(`${racine} .sec`)].filter(visible);
  if (premier) ajouter(document.getElementById("topbar"));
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
Object.assign(presentation, {
  lister: () => ["tipping", "prediction", "mission", "simulation", "history"].flatMap((m, i) => etapesModule(m, !i)),
  preparer() {
    document.querySelectorAll(".modal-bg.open").forEach(m => m.classList.remove("open")); ouvrirModules(false);
    presentation.vue = vue.mode;
  },
  entrer(e) {
    if (e.module !== state.appMode) setAppMode(e.module);
    appliquerPlis();
    if (vue.mode !== "3d") choisirVue("3d");
    if (!e.cible.matches(".sec")) return;
    e.cible.classList.remove("plie");   // tout est déplié pendant l'étape, puis remis comme avant
    presentation.details = [...e.cible.querySelectorAll("details:not([open])")]; presentation.details.forEach(d => { d.open = true; });
    tracerRubriques();
  },
  sortir() { presentation.details.forEach(d => { d.open = false; }); presentation.details = []; appliquerPlis(); },
  fermer() {
    setTippingSubTab("params"); ouvrirOngletBras("coord");
    if (vue.mode !== presentation.vue) choisirVue(presentation.vue);
  },
});
