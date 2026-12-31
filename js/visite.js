"use strict";
/* Ctrl + Maj + P : visite du site, page par page et sans texte ; la personne qui présente parle.
   Chargé par toutes les pages. L'étape en cours est gardée le temps de la visite, pour passer d'une page à l'autre. */
const PAGES_VISITE = ["index.html", "aide.html", "apropos.html", "configuration.html", "modules.html", "simulateur_3d.html"];
const CLE_VISITE = "eguard_presentation";
const presentation = { ouverte: false, etapes: [], i: 0, cible: null,
  ici: (location.pathname.split("/").pop() || "index").replace(/\.html$/, "") + ".html",
  preparer() {}, entrer() {}, sortir() {}, fermer() {} };   // le simulateur remplace ces fonctions
/** Étapes des pages simples : { cible, action }. */
presentation.lister = () => {
  const tous = (...q) => q.flatMap(s => [...document.querySelectorAll(s)]).filter(o => o.getBoundingClientRect().width).map(cible => ({ cible }));
  return {
    "index.html": () => tous("body", ".btn-start", "#btn-about", "#btn-help", "#btn-quit"),
    "aide.html": () => tous(".sommaire", "main .carte"),
    "apropos.html": () => tous("main .carte"),
    "configuration.html": () => { ouvrir("connexion", false); return tous("#p-connexion"); },
    "modules.html": () => tous("body"),
  }[presentation.ici]();
};
{
  const s = document.createElement("style");
  s.textContent = `#pres-cadre { position: fixed; z-index: 13; border: 3px solid #ffb020; border-radius: 12px; box-shadow: 0 0 0 200vmax rgba(10, 18, 34, .45); pointer-events: none; transition: left .3s, top .3s, width .3s, height .3s; }
#pres-cadre[hidden] { display: none; }
#pres-touches { position: fixed; z-index: 16; left: 14px; bottom: 14px; display: none; gap: 6px; }
#pres-touches button { width: 46px; height: 46px; padding: 0; border: 1px solid #c9d3e6; border-radius: 50%; background: #fff; color: #17315f; font-size: 21px; box-shadow: 0 4px 14px rgba(10, 18, 34, .3); }
@media (hover: none) { .en-presentation #pres-touches { display: flex; } }`;   // boutons : téléphone et tablette, sans clavier
  document.head.append(s);
  document.body.insertAdjacentHTML("beforeend", `<div id="pres-cadre" hidden></div><div id="pres-touches"><button type="button" aria-label="Précédent">‹</button><button type="button" aria-label="Suivant">›</button><button type="button" aria-label="Fermer">✕</button></div>`);
  document.querySelectorAll("#pres-touches button").forEach((b, i) => { b.onclick = [() => avancerPresentation(-1), () => avancerPresentation(1), () => fermerPresentation()][i]; });
}
const noterVisite = v => { try { v ? sessionStorage.setItem(CLE_VISITE, v) : sessionStorage.removeItem(CLE_VISITE); } catch (e) {} };
function allerPageVisite(page, etape) {
  noterVisite(`${page}|${etape}`);
  location.href = page === "simulateur_3d.html" ? page + "#tipping" : page;   // sans module, le simulateur renvoie à la page de choix
  }

/** La visite commence toujours par la page d'accueil. */
function basculerPresentation() {
  if (presentation.ouverte) fermerPresentation();
  else if (presentation.ici === PAGES_VISITE[0]) ouvrirPresentation();
  else allerPageVisite(PAGES_VISITE[0], 0);
}
/** Montre la page actuelle à partir d'une étape ; -1 : la dernière (retour en arrière). */
function ouvrirPresentation(etape = 0) {
  presentation.preparer();
  presentation.etapes = presentation.lister(); presentation.ouverte = true;
  document.body.classList.add("en-presentation");
  montrerEtape(etape < 0 ? presentation.etapes.length - 1 : Math.min(etape, presentation.etapes.length - 1), etape < 0 ? -1 : 1);
  requestAnimationFrame(suivreCadre);
}
function fermerPresentation() {
  if (!presentation.ouverte) return;
  presentation.ouverte = false; presentation.cible = null; noterVisite();
  document.getElementById("pres-cadre").hidden = true; document.body.classList.remove("en-presentation");
  presentation.sortir(); presentation.fermer();
}
function montrerEtape(i, sens = 1) {
  const e = presentation.etapes[i], champ = document.activeElement;
  presentation.i = i;
  if (champ && champ !== document.body) champ.blur();
  presentation.sortir(); presentation.entrer(e);
  if (e.action) e.action();
  if (!e.cible.getBoundingClientRect().width && presentation.etapes[i + sens]) return montrerEtape(i + sens, sens);   // rien à montrer (aucune étude comparée, par exemple)
  presentation.cible = e.cible;
  noterVisite(`${presentation.ici}|${i}`);   // la page se recharge quand on change de langue : la visite reprend ici
  if (e.cible === document.body) return scrollTo({ top: 0, behavior: "instant" });
  const c = conteneurDe(e.cible);
  if (c) return e.cible.scrollIntoView({ block: e.cible.offsetHeight > c.clientHeight ? "start" : "nearest", behavior: "instant" });
  const r = e.cible.getBoundingClientRect(), h = hautLibre(e.cible), place = innerHeight - h;
  if (r.top < h || r.bottom > innerHeight || innerWidth <= 960) scrollBy({ top: r.top - h - (r.height < place - 40 && innerWidth > 960 ? (place - r.height) / 2 : 16), behavior: "instant" });
}
/** Panneau qui défile autour de l'élément (la page entière ailleurs et sur téléphone). */
const conteneurDe = o => innerWidth > 960 ? o.closest("#panneau, #sidebar") : null;
/** Bas du bandeau quand il reste collé en haut de l'écran. */
function hautLibre(o) {
  const t = document.getElementById("topbar");
  return t && !t.contains(o) && ["sticky", "fixed"].includes(getComputedStyle(t).position) ? t.getBoundingClientRect().bottom : 0;
}
function avancerPresentation(sens) {
  const { cible, i, etapes, ici } = presentation;
  if (sens > 0 && cible.matches(".sec, .carte")) {   // rubrique plus haute que l'écran : on montre d'abord la suite
    const c = conteneurDe(cible), o = c || document.scrollingElement, bas = c ? Math.min(innerHeight, c.getBoundingClientRect().bottom) : innerHeight, reste = cible.getBoundingClientRect().bottom - bas;
    if (reste > 12) { const avant = o.scrollTop; o.scrollBy({ top: Math.min(reste + 14, (c ? c.clientHeight : innerHeight) - 130), behavior: "instant" }); if (o.scrollTop > avant + 2) return; }
  }
  if (etapes[i + sens]) return montrerEtape(i + sens, sens);
  const page = PAGES_VISITE[PAGES_VISITE.indexOf(ici) + sens];
  if (page) allerPageVisite(page, sens > 0 ? 0 : -1);
  else if (sens > 0) fermerPresentation();
}
/** Le cadre suit l'élément montré, limité à la partie visible de son panneau. */
function suivreCadre() {
  if (!presentation.ouverte) return;
  const o = presentation.cible, entier = o === document.body, r = entier ? { left: 5, top: 5, right: document.documentElement.clientWidth - 5, bottom: innerHeight - 5, width: 1 } : o.getBoundingClientRect();
  const c = conteneurDe(o), p = c ? c.getBoundingClientRect() : { top: entier ? 0 : hautLibre(o), bottom: innerHeight };
  const haut = Math.max(r.top - 5, p.top), bas = Math.min(r.bottom + 5, p.bottom), cadre = document.getElementById("pres-cadre");
  cadre.hidden = !r.width || bas <= haut;
  Object.assign(cadre.style, { left: `${Math.max(r.left - 5, 0)}px`, top: `${haut}px`, width: `${Math.min(r.right + 5, innerWidth) - Math.max(r.left - 5, 0)}px`, height: `${bas - haut}px` });
  requestAnimationFrame(suivreCadre);
}
// Flèches ou télécommande (Page suiv. / préc.) pour avancer, Échap pour fermer. Dans le simulateur, Espace reste l'arrêt d'urgence.
window.addEventListener("keydown", e => {
  if (!presentation.ouverte || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return fermerPresentation(); }
  if (e.target.closest && e.target.closest("input:not([type=range]):not([type=checkbox]), select, textarea")) return;
  if (/^[1-5f]$/i.test(e.key)) e.stopImmediatePropagation();
  else if (["ArrowRight", "ArrowLeft", "PageDown", "PageUp"].includes(e.key)) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) avancerPresentation(/Right|Down/.test(e.key) ? 1 : -1);
  }
}, true);
try {
  const [page, etape] = (sessionStorage.getItem(CLE_VISITE) || "").split("|");
  noterVisite();
  if (page === presentation.ici) window.addEventListener("load", () => setTimeout(() => ouvrirPresentation(+etape), page === "simulateur_3d.html" ? 400 : 50));
} catch (e) {}
