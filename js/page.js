"use strict";
/* Bandeau, écran « À bientôt » et pied de page communs à Configuration, Aide et À propos.
   À charger au début de <body> ; data-page donne la page affichée. */
const Page = (() => {
  const ici = document.currentScript.dataset.page;
  // ?de= : page d'où l'on vient (accueil, modules ou module du simulateur)
  const MODULES = ["tipping", "prediction", "mission", "simulation", "history"];
  let de = new URLSearchParams(location.search).get("de");
  if (de !== "accueil" && !MODULES.includes(de)) de = "modules";
  const retour = de === "accueil" ? "index.html" : de === "modules" ? "modules.html" : `simulateur_3d.html#${de}`;
  const TITRES = { configuration: "Configuration", aide: "Aide", apropos: "À propos" };
  const lien = (p, icone) => `<a class="nav-top" href="${p}.html?de=${de}" title="${TITRES[p]}"${p === ici ? ' aria-current="page"' : ""}>${icone}<span>${TITRES[p]}</span></a>`;
  document.body.insertAdjacentHTML("afterbegin", `
  <header id="topbar">
    <a class="nav-top garde" href="${retour}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M15 8H1.500M6 3.500L1.500 8 6 12.500"/></svg><span>Retour</span></a>
    <a class="brand" href="index.html"><img src="photos/logo-eguard-transparent.png" alt="Logo E-GUARD" /><span><strong>E-GUARD</strong><span>Rover d'intervention</span></span></a>
    <span class="titre-page">${TITRES[ici]}</span>
    <nav aria-label="Navigation">
      <a class="nav-top" href="index.html" title="Accueil"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 7.500L8 1.500l7 6M2.800 6.500v8h10.400v-8M6.300 14.500h3.400"/></svg><span>Accueil</span></a>
      ${lien("aide", '<svg class="rond" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.600"/><path d="M7.500 7.800a2.500 2.500 0 113.700 2.200c-.8.450-1.200.9-1.200 1.800M10 14.600v.01"/></svg>')}${lien("apropos", '<svg class="rond" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.600"/><path d="M10 9.200v5M10 5.900v.01"/></svg>')}${lien("configuration", '<span class="ico" aria-hidden="true">⚙</span>')}
      <button class="nav-top quitter" id="btn-quit" type="button" title="Quitter"><span class="ico" aria-hidden="true">✕</span><span>Quitter</span></button>
      <button class="nav-top" id="btn-theme" type="button" title="Changer de mode"><span class="ico" id="theme-icon" aria-hidden="true"></span><span id="theme-label"></span></button>
      <button class="nav-top garde" id="btn-langue" type="button"></button>
    </nav>
    <div class="schools"><img class="on-light" src="photos/logo-ecoles-transparent.png" alt="UM6P · EMINES" /><img class="on-dark" src="photos/logo-ecoles-sombre.png" alt="UM6P · EMINES" /></div>
  </header>
  <div id="bye" hidden><h2>À bientôt !</h2><p>Vous pouvez fermer cet onglet.</p><button class="btn plein" id="btn-back" type="button">Revenir à la page</button></div>`);
  const $ = id => document.getElementById(id);
  const api = {
    retour, surTheme: null,
    afficherTheme() {
      const sombre = Reglages.theme === "dark";
      $("theme-icon").textContent = sombre ? "☀️" : "🌙"; $("theme-label").textContent = sombre ? "Mode Clair" : "Mode Sombre";
      if (api.surTheme) api.surTheme();
    },
  };
  $("btn-theme").onclick = () => { Reglages.changerTheme(Reglages.theme === "dark" ? "light" : "dark"); api.afficherTheme(); };
  // Un navigateur refuse souvent de fermer un onglet ouvert par l'utilisateur : l'écran « À bientôt » s'affiche alors
  $("btn-quit").onclick = () => { window.close(); $("bye").hidden = false; $("btn-back").focus(); };
  $("btn-back").onclick = () => { $("bye").hidden = true; $("btn-quit").focus(); };
  api.afficherTheme();
  Reglages.boutonLangue($("btn-langue"));
  document.addEventListener("DOMContentLoaded", () => document.body.insertAdjacentHTML("beforeend", "<footer><strong>GROUPE 7</strong> · Projet Rover d'intervention · EMINES — UM6P · 2026-2027</footer>"));
  return api;
})();
