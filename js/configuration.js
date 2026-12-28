"use strict";
/* Page Configuration. Les champs « c-… » portent le nom du réglage (voir reglages.js),
   les champs « m-… » sont les dimensions et masses de l'étude en cours. */
const $ = id => document.getElementById(id);
const ONGLETS = ["connexion", "machine", "performance", "securite", "interface"];
const REGLAGES_PAR_ONGLET = {
  connexion: ["port", "baud", "autoServeur", "reconnexion"], machine: [],
  performance: ["vitesse", "vitesseLigne", "vitesseRover", "vitesseAnim", "qualite"],
  securite: ["vitesseMax", "confirmer", "arretCache"], interface: ["notifications", "sons", "animations"],
};
const MACHINE = { L1: "params", L2: "params", L3: "params", a: "params", h0: "params", mRover: "mass", mArm: "mass" };
const ETUDE_BASE = {
  params: { L1: 185, L2: 265, L3: 65, a: 55, h0: 56 },
  rover: { dir: 1, dAv: 175, zLat: 0, hRover: 113, objD: 150, objZPlat: 0, objDia: 30, objH: 80, phiDeg: 90 },
  tippingPriority: -1, mass: { mRover: 6.9, mArm: 1.8, mObjG: 100, slopePct: 15, brakeTorqueNm: 0.5, frictionMu: 0.6, moveDuration: 2 },
};
function lireEtude() {
  try {
    const e = JSON.parse(Reglages.lire("eguard_etude"));
    if (e && e.rover && Object.entries(MACHINE).every(([k, g]) => Number.isFinite(e[g] && e[g][k]))) return e;
  } catch (e) {}
  return structuredClone(ETUDE_BASE);
}

// ------------------------------------------------------------ champs
for (const c of document.querySelectorAll("[data-curseur]")) {
  const k = c.dataset.curseur, [min, max] = Reglages.BORNES[k], attributs = `min="${min}" max="${max}" step="${c.dataset.pas}"`;
  c.querySelector("label").insertAdjacentHTML("afterend", `<div class="duo"><input type="range" ${attributs} /><input type="number" id="c-${k}" ${attributs} required /></div>`);
  const [curseur, nombre] = c.querySelectorAll("input");
  curseur.setAttribute("aria-label", c.querySelector("label").textContent);
  curseur.oninput = () => { nombre.value = curseur.value; };
  nombre.oninput = () => { curseur.value = nombre.value; };
}
function remplirPorts(ports, choisi) {
  const s = $("c-port"); s.textContent = "";
  s.add(new Option("À choisir à la connexion", ""));
  for (const p of ports) s.add(new Option(p.nom, p.port));
  if (choisi && !ports.some(p => p.port === choisi)) s.add(new Option(`${choisi} (enregistré)`, choisi));
  s.value = choisi;
}
function ecrireChamp(k, v) {
  const c = $("c-" + k);
  if (k === "port") return remplirPorts([], v);
  if (c.type === "checkbox") c.checked = v; else c.value = v;
  if (c.type === "number") c.previousElementSibling.value = v;
}
function lireChamp(k) { const c = $("c-" + k); return c.type === "checkbox" ? c.checked : c.type === "number" || "nombre" in c.dataset ? parseFloat(c.value) : c.value; }
const TOUS = Object.values(REGLAGES_PAR_ONGLET).flat();
function lireTout() {
  const r = { serveur: $("c-serveur").value.trim() };
  for (const k of TOUS) r[k] = lireChamp(k);
  for (const k in MACHINE) r["m-" + k] = $("m-" + k).value;
  return r;
}
function remplirTout() {
  const e = lireEtude();
  $("c-serveur").value = Reglages.lire("eguard_serveur") || "";
  for (const k of TOUS) ecrireChamp(k, Reglages.valeurs[k]);
  for (const k in MACHINE) $("m-" + k).value = e[MACHINE[k]][k];
  $("i-theme").value = Reglages.theme; $("i-langue").value = Reglages.langue;
}

// ------------------------------------------------------------ onglets
let onglet = "connexion";
function ouvrir(o, noter = true) {
  onglet = ONGLETS.includes(o) ? o : "connexion";
  for (const k of ONGLETS) {
    $("p-" + k).hidden = k !== onglet;
    $("t-" + k).setAttribute("aria-selected", k === onglet); $("t-" + k).tabIndex = k === onglet ? 0 : -1;
  }
  $("btn-connecter").hidden = onglet !== "connexion";
  $("btn-save").classList.toggle("plein", onglet !== "connexion");
  if (noter) history.replaceState(null, "", location.search + "#" + onglet);
}
for (const k of ONGLETS) $("t-" + k).onclick = () => ouvrir(k);
document.querySelector(".onglets").onkeydown = e => {
  const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!d) return;
  ouvrir(ONGLETS[(ONGLETS.indexOf(onglet) + d + ONGLETS.length) % ONGLETS.length]); $("t-" + onglet).focus();
};
window.addEventListener("hashchange", () => ouvrir(location.hash.slice(1), false));

// ------------------------------------------------------------ enregistrement
let enregistre = "";
const modifie = () => JSON.stringify(lireTout()) !== enregistre;
function informer(texte, genre = "") { $("info").textContent = texte; $("info").className = genre; }
const retenir = e => e.preventDefault();   // le navigateur demande confirmation avant de perdre des modifications
function surveiller() { const m = modifie(); (m ? window.addEventListener : window.removeEventListener)("beforeunload", retenir); return m; }
function suivre() { document.querySelectorAll('[aria-invalid="true"]').forEach(c => c.removeAttribute("aria-invalid")); informer(surveiller() ? "Modifications non enregistrées" : ""); }
$("reglages").addEventListener("input", suivre);
$("reglages").addEventListener("change", suivre);

function refuser(champ, texte) {
  ouvrir(champ.closest("section").id.slice(2)); champ.setAttribute("aria-invalid", "true"); champ.focus();
  informer(texte, "err"); return false;
}
function enregistrer() {
  const r = lireTout();
  if (r.serveur && !/^[\w.-]+(:\d{1,5})?$/.test(r.serveur)) return refuser($("c-serveur"), "Adresse invalide. Exemple : 127.0.0.1:8000");
  for (const c of document.querySelectorAll('#reglages input[type="number"]')) {
    const v = parseFloat(c.value);
    if (!(v >= +c.min && v <= +c.max)) return refuser(c, `Une valeur est hors limites : elle doit être entre ${c.min} et ${c.max}.`);
  }
  Reglages.ecrire("eguard_serveur", r.serveur);
  const e = lireEtude(); let change = false;
  for (const k in MACHINE) { const v = parseFloat(r["m-" + k]); if (e[MACHINE[k]][k] !== v) { e[MACHINE[k]][k] = v; change = true; } }
  if (change) Reglages.ecrire("eguard_etude", JSON.stringify(e));
  Reglages.enregistrer(r, change);
  // La vitesse du bras est ramenée sous la vitesse maximale : on affiche la valeur gardée
  ecrireChamp("vitesse", Reglages.valeurs.vitesse);
  enregistre = JSON.stringify(lireTout()); surveiller();
  informer("Réglages enregistrés.", "ok");
  return true;
}
$("reglages").onsubmit = e => { e.preventDefault(); enregistrer(); };
$("btn-connecter").onclick = () => {
  if (!enregistrer()) return;
  try { sessionStorage.setItem("eguard_connecter", "1"); } catch (e) {}
  location.href = "simulateur_3d.html#simulation";
};
$("btn-reinit").onclick = () => {
  for (const k of REGLAGES_PAR_ONGLET[onglet]) ecrireChamp(k, Reglages.DEFAUT[k]);
  if (onglet === "connexion") $("c-serveur").value = "";
  if (onglet === "machine") for (const k in MACHINE) $("m-" + k).value = ETUDE_BASE[MACHINE[k]][k];
  suivre();
  if (modifie()) informer("Valeurs d'origine remises dans cet onglet. Enregistrez pour les garder.");
};

// ------------------------------------------------------------ thème et langue
$("i-theme").onchange = () => { Reglages.changerTheme($("i-theme").value); Page.afficherTheme(); };
Page.surTheme = () => { $("i-theme").value = Reglages.theme; };
// Changer de langue recharge la page : la saisie en cours est gardée
Reglages.avantLangue = () => { window.removeEventListener("beforeunload", retenir); if (modifie()) try { sessionStorage.setItem("eguard_brouillon", JSON.stringify(lireTout())); } catch (e) {} return true; };
$("i-langue").onchange = () => Reglages.changerLangue($("i-langue").value);

// ------------------------------------------------------------ essai de la liaison
$("btn-test").onclick = () => {
  const dire = (t, g = "") => { $("test-info").textContent = t; $("test-info").className = g; };
  const adresse = $("c-serveur").value.trim() || (Reglages.local ? location.host : "127.0.0.1:8000");
  let ws, fini = false;
  const finir = (t, g) => { if (fini) return; fini = true; clearTimeout(minuterie); $("btn-test").disabled = false; dire(t, g); if (ws) ws.close(); };
  const absent = () => finir("Serveur introuvable. Lancez demarrer_serveur.bat sur cet ordinateur, puis réessayez.", "err");
  $("btn-test").disabled = true; dire("Test en cours…");
  const minuterie = setTimeout(absent, 6000);
  if (!/^[\w.-]+(:\d{1,5})?$/.test(adresse)) return finir("Adresse invalide. Exemple : 127.0.0.1:8000", "err");
  try { ws = new WebSocket(`ws://${adresse}/ws`); } catch (e) { return absent(); }
  ws.onopen = () => ws.send(JSON.stringify({ type: "ports" }));
  ws.onclose = absent;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.type !== "ports" || fini) return;
    remplirPorts(m.ports, $("c-port").value);
    const n = m.ports.length;
    finir(!n ? "Serveur trouvé, aucune carte branchée." : n === 1 ? "Serveur trouvé, 1 carte détectée." : `Serveur trouvé, ${n} cartes détectées.`, "ok");
  };
};

// ------------------------------------------------------------ ouverture
remplirTout();
enregistre = JSON.stringify(lireTout());
try {
  const b = JSON.parse(sessionStorage.getItem("eguard_brouillon")); sessionStorage.removeItem("eguard_brouillon");
  if (b) { $("c-serveur").value = b.serveur; for (const k of TOUS) if (k in b) ecrireChamp(k, b[k]); for (const k in MACHINE) $("m-" + k).value = b["m-" + k]; suivre(); }
} catch (e) {}
ouvrir(location.hash.slice(1), false);
