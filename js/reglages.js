"use strict";
/* Réglages communs à toutes les pages (thème, langue, animations, configuration).
   Chargé dans <head>, avant l'affichage, pour éviter un flash. */
const Reglages = (() => {
  const CLE = "eguard_config";
  const local = ["127.0.0.1", "localhost"].includes(location.hostname);   // page ouverte par le serveur Python
  const DEFAUT = {
    autoServeur: local, reconnexion: true, port: "", baud: 115200,
    vitesse: 60, vitesseLigne: 120, vitesseRover: 0.25, vitesseAnim: 1, qualite: "haute",
    vitesseMax: 100, confirmer: false, arretCache: true,
    notifications: true, sons: false, animations: true,
  };
  const BORNES = { vitesse: [5, 100], vitesseLigne: [10, 400], vitesseRover: [0.15, 0.5], vitesseAnim: [0.4, 2.5], vitesseMax: [10, 100] };
  const CHOIX = { baud: [9600, 57600, 115200, 250000], qualite: ["haute", "moyenne", "basse"] };
  const lire = cle => { try { return localStorage.getItem(cle); } catch (e) { return null; } };
  const ecrire = (cle, v) => { try { v === null || v === "" ? localStorage.removeItem(cle) : localStorage.setItem(cle, v); } catch (e) {} };

  /** Ne garde que des valeurs du bon type et dans les bornes. */
  function valider(o) {
    const r = { ...DEFAUT };
    for (const k in DEFAUT) {
      const v = o && o[k];
      if (typeof v !== typeof DEFAUT[k]) continue;
      if (BORNES[k]) { if (Number.isFinite(v)) r[k] = Math.min(BORNES[k][1], Math.max(BORNES[k][0], v)); }
      else if (!CHOIX[k] || CHOIX[k].includes(v)) r[k] = v;
    }
    if (!/^[\w./-]{0,60}$/.test(r.port)) r.port = "";
    r.vitesse = Math.min(r.vitesse, r.vitesseMax);
    return r;
  }
  function charger() { let o = null; try { o = JSON.parse(lire(CLE)); } catch (e) {} return valider(o); }
  const api = {
    CLE, DEFAUT, BORNES, local, lire, ecrire, valider, valeurs: charger(),
    relire() { api.valeurs = charger(); afficher(); return api.valeurs; },
    enregistrer(o, etudeModifiee = false) {
      api.valeurs = valider(o);
      // La date prévient un simulateur ouvert dans un autre onglet que les dimensions ont changé
      const avant = (() => { try { return JSON.parse(lire(CLE)) || {}; } catch (e) { return {}; } })();
      ecrire(CLE, JSON.stringify({ ...api.valeurs, etudeLe: etudeModifiee ? Date.now() : avant.etudeLe || 0 }));
      afficher();
    },
    langue: lire("eguard_langue") === "en" ? "en" : "fr",
    avantLangue: null,   // une page peut garder une saisie en cours, ou refuser (renvoyer false)
    changerLangue(l) { if (api.avantLangue && !api.avantLangue()) return; ecrire("eguard_langue", l); location.reload(); },
    /** Bouton FR / EN : il porte le nom de l'autre langue. */
    boutonLangue(b) {
      const autre = api.langue === "en" ? "fr" : "en";
      b.setAttribute("translate", "no"); b.textContent = autre.toUpperCase(); b.lang = autre;
      b.title = autre === "en" ? "Switch to English" : "Passer en français"; b.setAttribute("aria-label", b.title);
      b.onclick = () => api.changerLangue(autre);
    },
    get theme() { return document.documentElement.dataset.theme === "dark" ? "dark" : "light"; },
    changerTheme(t) { t === "dark" ? document.documentElement.dataset.theme = "dark" : delete document.documentElement.dataset.theme; ecrire("eguard_theme", t); },
  };
  /** Ctrl + Maj + P : présentation du site, depuis n'importe quelle page. */
  api.presenter = () => {
    if (typeof basculerPresentation === "function") return basculerPresentation();
    try { sessionStorage.setItem("eguard_presentation", "1"); } catch (e) {}
    location.href = "simulateur_3d.html#tipping";
  };
  window.addEventListener("keydown", e => {
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "p") return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) api.presenter();
  }, true);
  function afficher() { document.documentElement.dataset.animations = api.valeurs.animations ? "oui" : "non"; }
  if (lire("eguard_theme") === "dark") document.documentElement.dataset.theme = "dark";
  document.documentElement.lang = api.langue;
  const s = document.createElement("style");
  s.textContent = '[data-animations="non"] *, [data-animations="non"] *::before { transition: none !important; animation: none !important; scroll-behavior: auto !important; }';
  document.head.append(s);
  afficher();
  return api;
})();
