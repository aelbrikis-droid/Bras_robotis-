"use strict";
/* Vues 2D : le rover et le bras vus de profil, aux cotes de la CAO, avec le paramétrage du rapport :
   repère (O, x, y), x vertical vers le haut, y horizontal vers la GAUCHE.
   1 = Bras 1 (OA), 2 = Bras 2 (JAB), 3 = effecteur (BM), 4 = manivelle (OI), 5 = bielle (IJ).
   θ1 = (x, x1), θ2 = (x1, x2), θ3 = (x2, x3), θ4 = angle entre l'horizontale et OI, positif quand I descend. */
const vue = { mode: "3d", aRefaire: true };
const MODULES_2D = ["tipping", "prediction", "simulation"];

// ------------------------------------------------------------ choix de la vue
function choisirVue(mode) {
  vue.mode = mode;
  try { localStorage.setItem("eguard_vue", mode); } catch (e) {}
  majVue();
}
function majVue() {
  const m = MODULES_2D.includes(state.appMode) ? vue.mode : "3d", w = document.getElementById("viewport-wrap");
  w.classList.toggle("vue-2d", m === "2d");
  document.querySelectorAll("#choix-vue button[data-vue]").forEach(b => b.classList.toggle("active", b.dataset.vue === m));
  handleResize();
  if (dernierCadrage) placerCamera(...dernierCadrage);
  demander2D();
}
const demander2D = () => { vue.aRefaire = true; };
/** Appelé à chaque image par animate() : ne redessine que si quelque chose a changé. */
function dessinerVues2D() {
  if (!vue.aRefaire) return;
  vue.aRefaire = false;
  for (const id of ["vue-2d", "arm-ws-2d"]) {
    const c = document.getElementById(id);
    if (c.clientWidth && c.clientHeight) dessinerSchema(c, id === "vue-2d");
  }
}

// ------------------------------------------------------------ zones atteignables
/** Contour exact de l'ensemble « dedans » : grille au pas donné, puis bords affinés par dichotomie. */
function contourDe(dedans, noeud, [x0, x1, y0, y1], pas = 10, affinage = 5) {
  const nx = Math.ceil((x1 - x0) / pas), ny = Math.ceil((y1 - y0) / pas), etat = [], bords = new Map(), aires = [], traits = [];
  for (let i = 0; i <= nx; i++) { etat.push([]); for (let j = 0; j <= ny; j++) etat[i].push(!!noeud(x0 + i * pas, y0 + j * pas)); }
  const bord = (i, j, k, l) => {
    const cle = i < k || j < l ? `${i},${j},${k},${l}` : `${k},${l},${i},${j}`;
    if (!bords.has(cle)) {
      let u = [x0 + i * pas, y0 + j * pas], v = [x0 + k * pas, y0 + l * pas];
      if (!etat[i][j]) [u, v] = [v, u];
      for (let n = 0; n < affinage; n++) { const m = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; if (dedans(...m)) u = m; else v = m; }
      bords.set(cle, u);
    }
    return bords.get(cle);
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(([k, l]) => etat[k][l]);
    if (!v.some(Boolean)) continue;
    const poly = [], sorties = [], entrees = [];
    c.forEach((o, n) => {
      const m = (n + 1) % 4;
      if (v[n]) poly.push([x0 + o[0] * pas, y0 + o[1] * pas]);
      if (v[n] !== v[m]) { const q = bord(...o, ...c[m]); (v[n] ? sorties : entrees).push([n, q]); poly.push(q); }
    });
    aires.push(poly);
    for (const [n, q] of sorties) traits.push([q, (entrees.find(z => z[0] > n) || entrees[0])[1]]);
  }
  return { aires, traits };
}
const zones2D = {};   // un contour gardé en mémoire par zone, recalculé seulement si les réglages changent
function zoneEnMemoire(nom, cle, calcul) {
  if (!zones2D[nom] || zones2D[nom].cle !== cle) zones2D[nom] = { cle, valeur: calcul() };
  return zones2D[nom].valeur;
}
function saisieCDC(x, y) {   // mêmes conditions que le calcul du pourcentage CDC (evaluateCDC)
  const p = state.params, rv = state.rover, r = mgi3DDL(x, y, state.phiSaisie, p);
  return r.ok && checkPosePhysicalConstraints(r.t1, r.t4, r.t3, p, rv.dAv, rv.hRover, true).ok ? r : null;
}
const saisieSure = (x, y) => { const r = saisieCDC(x, y); return !!r && Math.abs(Math.cos(r.t1 + r.t4)) >= 0.12; };
/** Point M à viser pour saisir l'objet à mi-hauteur. */
const positionObjet = (phi = state.phiSaisie) => { const p = state.params, rv = state.rover, r = reculPince(); return [hauteurSaisie() - rv.hRover - p.h0 - r * Math.cos(phi), rv.dAv + rv.objD - r * Math.sin(phi)]; };
/** Module 2 : le bras se place sur l'objet dès qu'un réglage change, s'il peut l'atteindre. */
function viserObjet() {
  if (state.appMode !== "prediction" || graspAnim || state.mission.estop) return;
  const r = saisieCDC(...positionObjet());
  if (!r) { demander2D(); return; }
  state.t1 = r.t1; state.t4 = r.t4; state.t3 = r.t3; updateUI();
}

// ------------------------------------------------------------ dessin
function couleurs2D() {
  return couleursTheme().nom === "dark"
    ? { 1: "#dbe6ff", 2: "#3f74ea", 3: "#7d8aa3", 4: "#ff8a7c", 5: "#94a3bd", sur1: "#14213d", sur2: "#ffffff", trait: "#050a14", t1: "#dbe6ff", t2: "#8fb2ff", t3: "#4fd0de", t4: "#ff8a7c", axe: "#e8eefc", cote: "#c3cde0",
        sol: "#1c2942", bordSol: "#7f8da8", chassis: "#3a4254", bordNoir: "#76829a", pneu: "#2a313e", jante: "#aab4c5", moyeu: "#39414f", bois: "#c99a63", support: "#8d97a8", moteur: "#454e60",
        servo: "#465064", doigt: "#97a4ba", objet: "#1fb6c9", bouchon: "#f59a3c", ok: "#4fd3a5", err: "#ff8f8f", G: "#f3a04c", force: "#56b8f0", zone: "#5b9bf5", zoneLarge: "#38bdd0" }
    : { 1: "#203864", 2: "#2f66e0", 3: "#5b6677", 4: "#c0322a", 5: "#a9bfe8", sur1: "#ffffff", sur2: "#ffffff", trait: "#0f1a30", t1: "#203864", t2: "#1a4dbf", t3: "#0b7487", t4: "#c0322a", axe: "#14213d", cote: "#2b3650",
        sol: "#ccd4de", bordSol: "#5b6677", chassis: "#24272d", bordNoir: "#0c0e12", pneu: "#262a31", jante: "#c3cad4", moyeu: "#4a525f", bois: "#d9b48a", support: "#9aa3b0", moteur: "#2b2f37",
        servo: "#2d333d", doigt: "#8b96a8", objet: "#14a3b5", bouchon: "#f08a24", ok: "#04785a", err: "#cc2424", G: "#b45309", force: "#0878b8", zone: "#2f6fe0", zoneLarge: "#1597ab" };
}

function dessinerSchema(c, complet) {
  const { g, w, h } = toile(c), T = couleursTheme(), K = couleurs2D(), p = state.params, rv = state.rover, genre = state.appMode;
  const q = [deg(state.t1), deg(state.t4), deg(state.t3)], m = mgd3DDL(state.t1, state.t4, state.t3, p);
  const surRover = genre !== "simulation" || state.armContext === "rover", dir = rv.dir;
  const sol = -(p.h0 + (surRover ? rv.hRover : 0)), beta = genre === "tipping" ? Math.atan(state.mass.slopePct / 100) : 0;
  const xO = (dir === 1 ? ROVER_GEO.frontX : ROVER_GEO.rearX) - dir * rv.dAv;
  const yR = X => dir * (X - xO);                     // abscisse du rover -> y du bras
  const cosB = Math.cos(beta), sinB = Math.sin(beta) * dir;
  const tourner = (x, y) => [x * cosB + y * sinB, y * cosB - x * sinB];   // la pente fait tourner tout le rover
  const R = p.L1 + p.L2 + p.L3;

  // ---- zones atteignables (gardées en mémoire)
  const reglages = [p.L1, p.L2, p.L3, p.a, p.h0, p.t1Min, p.t1Max, p.t4Min, p.t4Max, rv.dAv, rv.hRover].join();
  let zone = null, zoneLarge = null, points = [];
  if (genre === "prediction") {
    const cle = `${reglages},${state.phiSaisie}`;
    zone = zoneEnMemoire("saisie", cle, () => contourDe(saisieSure, saisieSure, [sol - 10, R, -120, R + 10]));
    points = zoneEnMemoire("cdc", cle, () => {
      const l = [];
      for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const x = sol + 40 + i * 12.5, y = rv.dAv + 100 + j * 12.5; l.push({ x, y, ok: saisieSure(x, y), cdc: i % 2 === 0 && j % 2 === 0 }); }
      return l;
    });
  } else if (genre === "simulation" && pilote.espace.afficher && pilote.espace.cellules.length) {
    const E = pilote.espace, bas = Math.floor(sol / CASE) * CASE, cadre = [bas - CASE, Math.ceil(R / CASE) * CASE + CASE, -130, Math.ceil(R / CASE) * CASE + CASE];
    const niveaux = () => new Map(E.cellules.map(o => [`${o.x},${o.y}`, o.n]));
    const phi = clamp(E.cle, 0, 180);
    zoneLarge = zoneEnMemoire("large" + c.id, E.base, () => { const n = niveaux(); return contourDe((x, y) => resoudreAuto(x, y).q, (x, y) => n.has(`${x},${y}`), cadre, CASE, 4); });
    zone = zoneEnMemoire("phi" + c.id, `${E.base},${E.cle}`, () => { const n = niveaux(); return contourDe((x, y) => resoudre(x, y, phi).q, (x, y) => n.get(`${x},${y}`) === 2, cadre, CASE, 4); });
  }

  // ---- cadrage : tout ce qui sera dessiné doit tenir entre les barres d'outils
  const coins = [[sol - 14, -140], [-20, 90]];
  if (surRover) for (const X of complet ? [-306, 268] : [xO - dir * 130, xO + dir * rv.dAv]) coins.push([sol, yR(X)], [-p.h0, yR(X)]);
  for (const k of "AJBMI") coins.push([m[k].x + 18, m[k].y], [m[k].x, m[k].y + 18]);
  if (genre === "simulation") for (const o of pilote.espace.cellules) coins.push([o.x, o.y]);
  if (genre === "simulation") coins.push([p.L1 + 25, -60]);
  if (genre === "prediction") { coins.push([sol + Math.max(140, rv.objZPlat + rv.objH + 12), rv.dAv + Math.max(215, rv.objD + 40)], [p.L1 + 40, 0]); for (const l of zone.traits) coins.push(l[0]); }
  const marge = complet ? { h: 26, b: genre === "simulation" ? 40 : genre === "tipping" ? 84 : 66, c: 34 } : { h: 10, b: 14, c: 10 };
  if (complet) {
    const r = c.getBoundingClientRect(), hud = document.getElementById("viewport-hud").getBoundingClientRect(), bas = document.getElementById("barre-bas").getBoundingClientRect();
    if (hud.height && hud.bottom > r.top && hud.top < r.bottom) marge.h += hud.bottom - r.top;
    if (bas.top < r.bottom && bas.bottom > r.top) marge.b += r.bottom - bas.top;
  }
  const t = coins.map(o => tourner(...o)), min = i => Math.min(...t.map(o => o[i])), max = i => Math.max(...t.map(o => o[i]));
  const [x0, x1, y0, y1] = [min(0), max(0), min(1), max(1)];
  const e = Math.max(0.05, Math.min((w - 2 * marge.c) / (y1 - y0), (h - marge.h - marge.b) / (x1 - x0)));
  if (e < 0.42) complet = false;   // petit écran : le dessin seul, sans les annotations
  const cx = w / 2 + e * (y0 + y1) / 2, cy = marge.h + (h - marge.h - marge.b - e * (x1 - x0)) * (complet ? 0.8 : 0.5) + e * x1;
  const P = (x, y) => { const [a, b] = tourner(x, y); return [cx - b * e, cy - a * e]; };
  c.repere = { ym: px => (cx - px) / e, xm: py => (cy - py) / e };   // pour les clics (pente nulle)

  // ---- outils
  const fin = clamp(e * 1.5, 0.8, 1.6);
  const chemin = (pts, ferme) => { g.beginPath(); pts.forEach((o, i) => i ? g.lineTo(...o) : g.moveTo(...o)); if (ferme) g.closePath(); };
  const ligne = (pts, couleur, l = 1, tirets = []) => { g.strokeStyle = couleur; g.lineWidth = l; g.setLineDash(tirets); g.lineJoin = g.lineCap = "round"; chemin(pts); g.stroke(); g.setLineDash([]); };
  const surface = (pts, couleur, bord) => { chemin(pts, true); g.fillStyle = couleur; g.fill(); if (bord) { g.strokeStyle = bord; g.lineWidth = fin; g.lineJoin = "round"; g.stroke(); } };
  const rect = (xa, xb, ya, yb, couleur, bord) => surface([P(xa, ya), P(xb, ya), P(xb, yb), P(xa, yb)], couleur, bord);
  const rond = (o, r, couleur, bord, l = fin) => { g.beginPath(); g.arc(...o, r, 0, 7); if (couleur) { g.fillStyle = couleur; g.fill(); } if (bord) { g.strokeStyle = bord; g.lineWidth = l; g.stroke(); } };
  const pointe = (o, angle, couleur, l = 7) => surface([o, [o[0] - l * Math.cos(angle - 0.4), o[1] - l * Math.sin(angle - 0.4)], [o[0] - l * Math.cos(angle + 0.4), o[1] - l * Math.sin(angle + 0.4)]], couleur);
  const fleche = (a, b, couleur, l = 1.5) => { const an = Math.atan2(b[1] - a[1], b[0] - a[0]); ligne([a, [b[0] - 4 * Math.cos(an), b[1] - 4 * Math.sin(an)]], couleur, l); pointe(b, an, couleur, 9); };
  const petit = "600 12px Roboto, sans-serif", math = "italic 19px Cambria, 'Times New Roman', serif";
  const texte = (s, x, y, couleur = T.encre, police = petit, place = "center", halo = T.fond) => {
    g.font = police; g.textAlign = place; g.textBaseline = "middle"; g.lineJoin = "round";
    const lg = g.measureText(s).width, d = place === "left" ? 0 : place === "right" ? lg : lg / 2;
    x = clamp(x, d + 4, Math.max(d + 4, w - lg + d - 4));   // jamais coupé par le bord
    if (halo) { g.strokeStyle = halo; g.lineWidth = 4; g.strokeText(s, x, y); } g.fillStyle = couleur; g.fillText(s, x, y);
  };
  const cote = (a, b, s, ecart, couleur = K.cote, sousLigne = 0) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 4) return;
    const n = [-(b[1] - a[1]) / d * ecart, (b[0] - a[0]) / d * ecart], A = [a[0] + n[0], a[1] + n[1]], B = [b[0] + n[0], b[1] + n[1]], an = Math.atan2(B[1] - A[1], B[0] - A[0]);
    if (ecart) { ligne([a, A], couleur, 0.8, [3, 3]); ligne([b, B], couleur, 0.8, [3, 3]); }
    ligne([A, B], couleur, 1.3); pointe(B, an, couleur, 8); pointe(A, an + Math.PI, couleur, 8);
    texte(s, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2 + sousLigne, couleur, petit, "center", sousLigne ? K.sol : T.fond);
  };
  /** Arc orienté de la direction a vers la direction b, avec son nom. */
  const arc = (o, a, b, r, s, couleur, avantArc = false) => {
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)), mil = Math.abs(d) >= 0.5 ? a + d / 2 : avantArc ? a - (Math.sign(d) || 1) * 0.22 : b + (Math.sign(d) || 1) * 0.35;   // petit angle : nom à côté
    g.strokeStyle = couleur; g.lineWidth = 2; g.lineCap = "round"; g.beginPath(); g.arc(...o, r, a, b, d < 0); g.stroke();
    if (Math.abs(d) * r > 12) pointe([o[0] + r * Math.cos(b), o[1] + r * Math.sin(b)], b + Math.sign(d) * (Math.PI / 2 - 3 / r), couleur, 8);
    texte(s, o[0] + (r + 15) * Math.cos(mil), o[1] + (r + 15) * Math.sin(mil), couleur, math);
  };
  const direction = (a, b) => { const A = P(a.x, a.y), B = P(b.x, b.y); return Math.atan2(B[1] - A[1], B[0] - A[0]); };
  /** Repère attaché à une pièce : u le long de la pièce, v perpendiculaire (vers l'avant). */
  const attache = (o, vers) => { const d = Math.hypot(vers.x - o.x, vers.y - o.y) || 1, a = (vers.x - o.x) / d, b = (vers.y - o.y) / d; return (u, v) => P(o.x + u * a - v * b, o.y + u * b + v * a); };
  const barre = (a, b, couleur) => {   // pièce de 30 mm de large aux bouts ronds, comme la CAO
    const A = P(a.x, a.y), B = P(b.x, b.y), an = Math.atan2(B[1] - A[1], B[0] - A[0]), r = 15 * e;
    g.beginPath(); g.arc(...B, r, an - Math.PI / 2, an + Math.PI / 2); g.arc(...A, r, an + Math.PI / 2, an + 1.5 * Math.PI); g.closePath();
    g.fillStyle = couleur; g.fill(); g.strokeStyle = K.trait; g.lineWidth = fin; g.stroke();
  };
  const remplir = (z, couleur, bord, opacite) => {
    g.beginPath(); for (const l of z.aires) l.forEach((o, i) => { const s = P(...o); i ? g.lineTo(...s) : (i || g.closePath(), g.moveTo(...s)); }); g.closePath();
    g.globalAlpha = opacite; g.fillStyle = couleur; g.fill(); g.globalAlpha = 1;
    g.beginPath(); for (const [a, b] of z.traits) { g.moveTo(...P(...a)); g.lineTo(...P(...b)); } g.strokeStyle = bord; g.lineWidth = complet ? 2.2 : 1.4; g.lineCap = "round"; g.stroke();
  };

  // ---- fond, portées théoriques, zones
  g.fillStyle = T.fond; g.fillRect(0, 0, w, h);
  const pas = 50 * e > 26 ? 50 : 100;
  for (let v = -2000; v <= 2000; v += pas) { ligne([[cx - v * e, 0], [cx - v * e, h]], T.grille, 1); ligne([[0, cy - v * e], [w, cy - v * e]], T.grille, 1); }
  if (complet && genre !== "tipping") {
    const phi = genre === "prediction" ? state.phiSaisie : rad(clamp(pilote.espace.cle || 90, 0, 180));
    const rondTirets = (o, r, tirets) => { g.setLineDash(tirets); rond(o, r * e, null, T.nom === "dark" ? "#566582" : "#a9b4c6", 1.2); g.setLineDash([]); };
    rondTirets(P(p.L3 * Math.cos(phi), p.L3 * Math.sin(phi)), p.L1 + p.L2, [9, 6]); rondTirets(P(0, 0), R, [2, 5]);
  }
  if (zoneLarge) remplir(zoneLarge, K.zoneLarge, K.zoneLarge, 0.10);
  if (zone) remplir(zone, K.zone, K.zone, 0.20);

  // ---- sol
  surface([P(sol, y1 + 3000), P(sol, y0 - 3000), P(sol - 3000, y0 - 3000), P(sol - 3000, y1 + 3000)], K.sol); ligne([P(sol, y0 - 3000), P(sol, y1 + 3000)], K.bordSol, 2);

  // ---- zone cible du CDC et objet à saisir
  if (genre === "prediction") {
    for (const o of points) rond(P(o.x, o.y), clamp((o.cdc ? 3.6 : 2) * e, 1.1, o.cdc ? 4.5 : 2.6), o.ok ? K.ok : K.err);
    const y = rv.dAv + rv.objD, z = sol + rv.objZPlat;
    if (rv.objZPlat > 1) rect(sol, z, y - DEMI_SUPPORT, y + DEMI_SUPPORT, K.support, K.trait);
    const ro = rv.objDia / 2, hc = rv.objH - 8;
    rect(z + hc, z + rv.objH, y - ro * 0.73, y + ro * 0.73, K.bouchon, K.trait); rect(z, z + hc, y - ro, y + ro, K.objet, K.trait);
    g.globalAlpha = 0.28; rect(z + 1, z + hc - 1, y + ro * 0.4, y + ro * 0.73, "#ffffff"); g.globalAlpha = 1;
    if (complet) { const haut = rv.objZPlat < 50, o = P(sol + (haut ? 140 : 40), rv.dAv + (haut ? 150 : 92)); texte("zone cible", o[0], o[1] + (haut ? -14 : 14), K.ok, "600 13px Roboto, sans-serif", haut ? "center" : "right"); }
  }

  // ---- rover vu de profil
  if (surRover) {
    const X = (a, b, ya, yb, k, bord) => rect(sol + a, sol + b, yR(ya), yR(yb), k, bord);
    X(83, 93, 53, 126, K.moyeu, K.bordNoir); X(71, 105, 70, 82, K.support, K.bordNoir);             // pivot de la suspension
    X(105, 113, -298, 121, K.chassis, K.bordNoir); X(105, 113, 129, 262, K.chassis, K.bordNoir);     // plaques du châssis dragon
  }
  rect(-p.h0, -p.h0 + 5, -130, 70, K.bois, K.trait);
  // ---- fin de course et moteurs
  const f = state.fc1Roller, bf = f.x > 0 ? 0 : -p.h0;
  const contacts = [state.fc1Active && "FC1", state.fc2Active && "FC2"].filter(Boolean), allume = contacts.length > 0;   // vus de profil, les deux capteurs se superposent
  if (allume) { g.globalAlpha = 0.25; rond(P(bf + 18, -86), 34 * e, "#ff2020"); g.globalAlpha = 1; }
  rect(bf + 5, bf + 25, -103, -73, allume ? "#ff2020" : K.moteur, K.bordNoir); rect(bf + 10, bf + 13, -113, -103, K.support); rect(bf + 17, bf + 20, -113, -103, K.support);
  ligne([P(bf + 25, -96), P(bf + 28, -94), P(f.y - p.h0 - 2, f.x)], K.bordNoir, fin * 1.4); rond(P(f.y - p.h0, f.x), 3.2 * e, allume ? "#ff2020" : K.support, K.bordNoir);
  if (allume && complet) { const o = P(bf + 40, -128); texte(contacts.join(" + "), o[0], o[1], K.err, "700 13px Roboto, sans-serif"); }
  rect(-p.h0 + 5, -21, -26, 26, K.support, K.trait); rect(-21, 21, -21, 21, K.moteur, K.bordNoir);
  for (const a of [-15.5, 15.5]) for (const b of [-15.5, 15.5]) rond(P(a, b), 2.2 * e, K.support);

  if (surRover) for (const Xr of [ROVER_GEO.axleFrontX, ROVER_GEO.axleRearX]) {                      // roues Mecanum
    const o = P(sol + 76, yR(Xr)), po = (r, a) => [o[0] + r * e * Math.cos(a), o[1] + r * e * Math.sin(a)], n = 15, d = 2 * Math.PI / n;
    rond(o, 76 * e, K.pneu, K.bordNoir);
    const etoile = []; for (let i = 0; i < n; i++) etoile.push(po(52, i * d), po(70, (i + 0.62) * d), po(71, (i + 0.95) * d), po(57, (i + 0.98) * d));
    surface(etoile, K.jante, K.moyeu);
    if (e > 0.35) for (let i = 0; i < n; i++) rond(po(65, (i + 0.8) * d), 2.6 * e, K.moyeu);
    for (let i = 0; i < 6; i++) rond(po(30, i * Math.PI / 3 + 0.3), 3 * e, K.moyeu);
    rond(o, 15 * e, K.jante, K.moyeu); rond(o, 8.5 * e, K.moyeu); rond(o, 3.4 * e, K.jante);
  }

  // ---- trajet et consigne (contrôle du bras)
  if (genre === "simulation") {
    if (pilote.onglet === "trajet") {
      for (const s of pilote.apercu || []) ligne([P(s.a.x, s.a.y), P(s.b.x, s.b.y)], s.ok ? K.ok : K.err, 2.5);
      pilote.points.forEach((o, i) => { const [a, b] = P(o.xm, o.ym); rond([a, b], 4, T.encre); texte(i + 1, a + 10, b - 10); });
    }
    if (pilote.objets.fantome.visible) { const o = pointsDe(pilote.cmd); ligne([o.O, o.A, o.B, o.M].map(o => P(o.x, o.y)), "#f97316", 2, [6, 4]); }
  }

  // ---- bras : manivelle 4, bielle 5, bras 1, bras 2, puis pince 3
  const O = P(0, 0), S = Object.fromEntries([..."OAIJBM"].map(k => [k, P(m[k].x, m[k].y)]));
  const b1 = attache(m.O, m.A), b2 = attache(m.A, m.B);
  surface([b1(-15, 0), b1(-15, -70), b1(15, -70), b1(15, 0)], K[1], K.trait);                       // patte du bras 1 qui appuie sur le fin de course
  barre(m.O, m.I, K[4]); barre(m.I, m.J, K[5]); barre(m.O, m.A, K[1]); barre(m.J, m.B, K[2]);
  surface([b2(p.L2 - 28, -12), b2(p.L2 + 10, -12), b2(p.L2 + 10, 12), b2(p.L2 - 28, 12)], K.servo, K.bordNoir);   // servo du poignet
  const bp = p.L3 > 0 ? attache(m.B, m.M) : b2, fd = Math.max(p.L3 - 27, 20), main = (ua, ub, v, k) => surface([bp(ua, -v), bp(ub, -v), bp(ub, v), bp(ua, v)], k, K.bordNoir);
  main(4, fd, 14, K.servo); main(fd - 2, fd + 6, 7, K.support); main(fd + 6, p.L3 + 13, 6.5, K.doigt);
  for (const k of ["O", "A", "I", "J", "B"]) rond(S[k], clamp(6.5 * e, 2.6, 7), T.nom === "dark" ? "#e8eefc" : "#ffffff", K.trait, clamp(3 * e, 1.2, 3));
  rond(S.M, clamp(4 * e, 2.2, 5), "#dc2626", "#ffffff", 1.2);
  if (!complet) return;

  // ---- repère (O, x, y)
  const la = clamp(78 * e, 46, 80) / e, encre = K.axe;
  const fx = P(la, 0), fy = P(0, la);
  fleche(O, fx, encre, 1.8); fleche(O, fy, encre, 1.8); texte("x", fx[0] + 13, fx[1] + 5, encre, math); texte("y", fy[0] - 4, fy[1] - 14, encre, math);

  // ---- angles du paramétrage
  const dx = direction({ x: 0, y: 0 }, { x: 1, y: 0 }), d1 = direction(m.O, m.A), d2 = direction(m.A, m.B), d3 = p.L3 > 0 ? direction(m.B, m.M) : d2, dI = direction(m.O, m.I), dH = direction({ x: 0, y: 0 }, { x: 0, y: -1 }), dG = dH + Math.PI;
  const prolonge = (o, a, r) => ligne([o, [o[0] + r * Math.cos(a), o[1] + r * Math.sin(a)]], K.cote, 1.2, [6, 5]);
  const t2 = 90 - q[1] - q[0];
  if (genre !== "tipping") {
    const r1 = clamp(p.L1 * e * 0.42, 30, 90), r2 = clamp(p.L2 * e * 0.22, 30, 56), r4 = clamp(p.L2 * e * 0.42, 54, 100), r3 = clamp((p.L3 + 26) * e, 44, 84), ri = p.a * e + 22;
    prolonge(S.A, d1, r2 + 16); prolonge(S.A, dG, r4 + 14); prolonge(S.B, d2, r3 + 12); prolonge(O, dH, ri + 16);
    arc(O, dx, d1, r1, "θ₁", K.t1); arc(S.A, d1, d2, r2, "θ₂", K.t2); arc(S.A, dG, d2, r4, "θ₄", K.t4, true); arc(S.B, d2, d3, r3, "θ₃", K.t3); arc(O, dH, dI, ri, "θ₄", K.t4);
  }

  // ---- noms des points, à l'écart des pièces
  const nom = (k, ex, ey) => texte(k, S[k][0] + ex, S[k][1] + ey, encre, math), r = 15 * e + 9;
  nom("O", r * 0.75, r * 0.95); nom("I", r * 0.95, -r * 0.5); nom("J", r * 0.6, -r * 0.9);
  const aJ = d2 + Math.PI, ecartJ = Math.atan2(Math.sin(aJ - d1), Math.cos(aJ - d1)), aA = genre === "tipping" ? d1 - 0.9 : d1 + ecartJ / 2, rA = genre === "tipping" ? r * 1.1 : clamp(r / Math.max(0.3, Math.abs(Math.sin(ecartJ / 2))), 24, 50);
  nom("A", Math.cos(aA) * rA, Math.sin(aA) * rA); nom("B", r * 0.9, -r * 0.5); nom("M", 0, 13 * e + 13);

  if (genre === "prediction") {
    const long = (a, b, s, u, encreTexte) => {   // longueur écrite dans la pièce
      const A = P(a.x, a.y), B = P(b.x, b.y); let an = Math.atan2(B[1] - A[1], B[0] - A[0]); if (Math.abs(an) > Math.PI / 2) an += Math.PI;
      if (30 * e < 13 || Math.hypot(B[0] - A[0], B[1] - A[1]) < 90) return;
      g.save(); g.translate(A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u); g.rotate(an); g.font = "700 12px Roboto, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = encreTexte; g.fillText(s, 0, 1); g.restore();
    };
    long(m.O, m.A, `L₁ = ${p.L1}`, 0.55, K.sur1); long(m.A, m.B, `L₂ = ${p.L2}`, 0.55, K.sur2);
    // ---- distance de l'objet à la face avant, comme sur le terrain
    const face = dir === 1 ? "face avant" : "face arrière", bas = 30 / e, F = P(sol - bas, rv.dAv);
    ligne([P(-p.h0 + 26, rv.dAv), [F[0], F[1] + 14]], K.cote, 1.3, [6, 5]); ligne([P(sol + hauteurSaisie(), rv.dAv + rv.objD), P(sol - bas - 14 / e, rv.dAv + rv.objD)], K.cote, 1.3, [6, 5]);
    cote(P(sol - bas, rv.dAv + rv.objD), F, `D = ${rv.objD}`, 0, K.cote, -12);
    cote(F, P(sol - bas, 0), `d_av = ${rv.dAv}`, 0, K.cote, -12); ligne([P(sol, 0), P(sol - bas - 14 / e, 0)], K.cote, 1.3, [6, 5]);
    texte(face, F[0], F[1] + 23, K.cote, petit, "center", K.sol);
    if (!saisieCDC(...positionObjet())) texte("Objet hors de portée avec ces réglages", 18, marge.h, K.err, "700 14px Roboto, sans-serif", "left");
  } else if (genre === "simulation") {
    ligne([S.M, P(m.M.x, 0)], K.cote, 1, [4, 4]); ligne([S.M, P(0, m.M.y)], K.cote, 1, [4, 4]);
  }

  // ---- stabilité
  const s = state.stabAffichee || state.lastStability;
  if (genre === "tipping" && s) {
    const av = yR(ROVER_GEO.axleFrontX), ar = yR(ROVER_GEO.axleRearX), z = yR(s.zmpX), G = P(sol + s.cog.y, yR(s.cog.x)), Pz = P(sol, z), etat = s.stable ? K.ok : K.err;
    ligne([G, Pz], etat, 2, [6, 4]); fleche(G, [G[0], G[1] + 46], K.G, 2.6);
    rond(G, 7, T.fond, K.G, 2.5); g.fillStyle = K.G; for (const a of [0, Math.PI]) { g.beginPath(); g.moveTo(...G); g.arc(...G, 7, a, a + Math.PI / 2); g.fill(); }
    const aDroite = Pz[0] <= G[0]; texte(`G · ${s.mTot.toFixed(1)} kg`, G[0] + (aDroite ? 13 : -13), G[1] + 30, K.G, "700 13px Roboto, sans-serif", aDroite ? "left" : "right");
    rond(Pz, 5, etat, T.fond, 1.5);
    const signe = v => `${v >= 0 ? "+" : ""}${v.toFixed(0)}`, sens = dir === 1 ? -1 : 1;
    cote(P(sol, z), P(sol, av), `AV ${signe(s.margAv)} mm`, 30 * sens, s.margAv > 0 ? K.ok : K.err, -12); cote(P(sol, z), P(sol, ar), `AR ${signe(s.margAr)} mm`, -30 * sens, s.margAr > 0 ? K.ok : K.err, -12);
    for (const [y, n] of [[av, s.nFL + s.nFR], [ar, s.nRL + s.nRR]]) { const a = P(sol, y), b = P(sol + clamp(n * 0.9, 16, 64) / e, y); fleche(a, b, K.force, 3); texte(n < 0 ? "LÈVE" : `${n.toFixed(0)} N`, b[0], b[1] - 11, K.force, "700 12px Roboto, sans-serif"); }
    texte(`Pente ${state.mass.slopePct} % (${deg(beta).toFixed(1)}°)`, w - 14, h - marge.b + 52, K.cote, "700 13px Roboto, sans-serif", "right", K.sol);
    cote(P(sol, 0), P(sol, rv.dAv), `d_av = ${rv.dAv}`, -56, K.cote, 13);
  }

  // ---- valeurs des angles
  const valeurs = [["θ₁", q[0], K.t1], ["θ₂", t2, K.t2], ["θ₃", q[2], K.t3], ["θ₄", q[1], K.t4]].map(([n, v, k]) => [n, `${v.toFixed(1)}°`, k]), bx = w - 118, by = marge.h - 14;
  if (genre === "simulation") valeurs.push(["x", `${m.M.x.toFixed(0)} mm`, encre], ["y", `${m.M.y.toFixed(0)} mm`, encre]);
  if (genre !== "tipping" && w > 520) {
    g.globalAlpha = 0.92; g.fillStyle = T.fond; g.strokeStyle = T.grille; g.lineWidth = 1; g.beginPath(); g.rect(bx, by, 106, 10 + 22 * valeurs.length); g.fill(); g.globalAlpha = 1; g.stroke();
    valeurs.forEach(([n, v, k], i) => { texte(n, bx + 12, by + 16 + 22 * i, k, math, "left", null); texte(v, bx + 94, by + 16 + 22 * i, T.encre, "600 13px Roboto, sans-serif", "right", null); });
  }
}
function clicVue2D(e) {
  if (state.appMode !== "simulation") return;
  const k = e.currentTarget.repere, xm = Math.round(k.xm(e.offsetY)), ym = Math.round(k.ym(e.offsetX));
  if (pilote.onglet === "trajet") return ajouterPoint({ xm, ym });
  if (pilote.onglet !== "coord") ouvrirOngletBras("coord");
  choisirCible(xm, ym);
}
