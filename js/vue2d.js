"use strict";
/* Vues 2D, paramétrées comme le schéma cinématique du rapport :
   repère (O, x, y), x vertical vers le haut, y horizontal vers la GAUCHE.
   1 = Bras 1 (OA), 2 = Bras 2 (JAB), 3 = effecteur (BM), 4 = manivelle (OI), 5 = bielle (IJ).
   θ1 = (x, x1), θ2 = (x1, x2), θ3 = (x2, x3), θ4 = angle entre l'horizontale et OI, positif quand I descend. */
const vue = { mode: "3d", aRefaire: true };
const MODULES_2D = ["tipping", "prediction", "simulation"];

// ------------------------------------------------------------ choix de la vue
function choisirVue(mode, montage = null) {
  if (montage && montage !== state.armContext) { setArmContext(montage); if (state.armContext !== montage) return; }
  vue.mode = mode;
  try { localStorage.setItem("eguard_vue", mode); } catch (e) {}
  majVue();
}
function majVue() {
  const m = MODULES_2D.includes(state.appMode) ? vue.mode : "3d", w = document.getElementById("viewport-wrap");
  w.classList.toggle("vue-2d", m === "2d"); w.classList.toggle("vue-duo", m === "duo");
  document.querySelectorAll("#choix-vue button[data-vue]").forEach(b => b.classList.toggle("active", b.dataset.vue === m && (!b.dataset.montage || b.dataset.montage === state.armContext)));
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

// ------------------------------------------------------------ dessin
function couleurs2D() {
  return couleursTheme().nom === "dark"
    ? { 1: "#ff7b72", 2: "#b8c2d6", 3: "#c79bff", 4: "#dfe6f5", 5: "#f2c14e", axe: "#7fa9ff", plaque: "#5b6474", roue: "#8c97ab", cote: "#9eabc3", ok: "#4fd3a5", err: "#ff8f8f", G: "#f3a04c" }
    : { 1: "#990f0f", 2: "#5d6470", 3: "#6a1b9a", 4: "#22302b", 5: "#c78f0a", axe: "#2f5ea8", plaque: "#26282c", roue: "#59616e", cote: "#56637d", ok: "#04785a", err: "#cc2424", G: "#b45309" };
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

  // ---- cadrage : tout ce qui sera dessiné doit tenir entre les barres d'outils
  const coins = [[sol, -130], [-20, 90]];
  if (surRover) for (const X of complet ? [-300, 262] : [xO - dir * 130, xO + dir * rv.dAv]) coins.push([sol, yR(X)], [-p.h0, yR(X)]);
  if (genre === "simulation") {
    for (const o of pilote.espace.cellules) coins.push([o.x, o.y]);
    coins.push([p.L1 + 25, -60]);
  } else for (const k of "AJBMI") coins.push([m[k].x, m[k].y]);
  if (genre === "prediction") { coins.push([sol + 140, rv.dAv + 215], [p.L1 + 40, 0]); for (const o of state.nuage.sur) coins.push([o.x, o.y]); }
  const marge = complet ? { h: 26, b: genre === "simulation" ? 26 : 62, c: 46 } : { h: 10, b: 10, c: 12 };
  if (complet) {
    const r = c.getBoundingClientRect(), hud = document.getElementById("viewport-hud").getBoundingClientRect(), bas = document.getElementById("barre-bas").getBoundingClientRect();
    if (hud.height && hud.bottom > r.top && hud.top < r.bottom) marge.h += hud.bottom - r.top;
    if (bas.top < r.bottom && bas.bottom > r.top) marge.b += r.bottom - bas.top;
  }
  const t = coins.map(o => tourner(...o)), min = i => Math.min(...t.map(o => o[i])), max = i => Math.max(...t.map(o => o[i]));
  const [x0, x1, y0, y1] = [min(0), max(0), min(1), max(1)];
  const e = Math.max(0.05, Math.min((w - 2 * marge.c) / (y1 - y0), (h - marge.h - marge.b) / (x1 - x0)));
  const cx = w / 2 + e * (y0 + y1) / 2, cy = marge.h + (h - marge.h - marge.b - e * (x1 - x0)) / 2 + e * x1;
  const P = (x, y) => { const [a, b] = tourner(x, y); return [cx - b * e, cy - a * e]; };
  c.repere = { ym: px => (cx - px) / e, xm: py => (cy - py) / e };   // pour les clics (pente nulle)

  // ---- outils
  const ligne = (pts, couleur, l = 1, tirets = []) => { g.strokeStyle = couleur; g.lineWidth = l; g.setLineDash(tirets); g.lineJoin = g.lineCap = "round"; g.beginPath(); pts.forEach((o, i) => i ? g.lineTo(...o) : g.moveTo(...o)); g.stroke(); g.setLineDash([]); };
  const surface = (pts, couleur) => { g.fillStyle = couleur; g.beginPath(); pts.forEach((o, i) => i ? g.lineTo(...o) : g.moveTo(...o)); g.fill(); };
  const rect = (xa, xb, ya, yb, couleur) => surface([P(xa, ya), P(xb, ya), P(xb, yb), P(xa, yb)], couleur);
  const pointe = (o, angle, couleur, l = 7) => surface([o, [o[0] - l * Math.cos(angle - 0.4), o[1] - l * Math.sin(angle - 0.4)], [o[0] - l * Math.cos(angle + 0.4), o[1] - l * Math.sin(angle + 0.4)]], couleur);
  const fleche = (a, b, couleur, l = 1.5) => { ligne([a, b], couleur, l); pointe(b, Math.atan2(b[1] - a[1], b[0] - a[0]), couleur, 8); };
  const texte = (s, x, y, couleur = T.encre, police = "12px Roboto, sans-serif", place = "center") => {
    g.font = police; g.textAlign = place; g.textBaseline = "middle"; g.lineJoin = "round";
    const lg = g.measureText(s).width, d = place === "left" ? 0 : place === "right" ? lg : lg / 2;
    x = clamp(x, d + 4, Math.max(d + 4, w - lg + d - 4));   // jamais coupé par le bord
    g.strokeStyle = T.fond; g.lineWidth = 4; g.strokeText(s, x, y); g.fillStyle = couleur; g.fillText(s, x, y);
  };
  const math = "italic 15px Cambria, 'Times New Roman', serif";
  const vecteur = (s, x, y, couleur) => { texte(s, x, y, couleur, math); g.font = math; const d = g.measureText(s).width / 2; ligne([[x - d, y - 10], [x + d, y - 10]], couleur, 1); pointe([x + d + 1, y - 10], 0, couleur, 4); };
  const cote = (a, b, s, ecart, couleur = K.cote) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (d < 4) return;
    const n = [-(b[1] - a[1]) / d * ecart, (b[0] - a[0]) / d * ecart], A = [a[0] + n[0], a[1] + n[1]], B = [b[0] + n[0], b[1] + n[1]], an = Math.atan2(B[1] - A[1], B[0] - A[0]);
    ligne([a, A], couleur, 0.7, [2, 3]); ligne([b, B], couleur, 0.7, [2, 3]); ligne([A, B], couleur, 1); pointe(B, an, couleur, 6); pointe(A, an + Math.PI, couleur, 6);
    texte(s, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, couleur);
  };
  /** Arc orienté de la direction a vers la direction b, avec sa valeur. */
  const arc = (o, a, b, r, s, couleur) => {
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)), mil = Math.abs(d) < 0.5 ? b + (Math.sign(d) || 1) * 0.35 : a + d / 2;   // petit angle : valeur à côté du bras
    g.strokeStyle = couleur; g.lineWidth = 1.4; g.beginPath(); g.arc(...o, r, a, b, d < 0); g.stroke();
    if (Math.abs(d) * r > 9) pointe([o[0] + r * Math.cos(b), o[1] + r * Math.sin(b)], b + Math.sign(d) * (Math.PI / 2 - 3 / r), couleur, 7);
    const cos = Math.cos(mil);
    texte(s, o[0] + (r + 9) * cos, o[1] + (r + 12) * Math.sin(mil), couleur, "600 12px Roboto, sans-serif", cos > 0.12 ? "left" : cos < -0.12 ? "right" : "center");
  };
  const direction = (a, b) => { const A = P(a.x, a.y), B = P(b.x, b.y); return Math.atan2(B[1] - A[1], B[0] - A[0]); };

  g.fillStyle = T.fond; g.fillRect(0, 0, w, h);
  const pas = 100 * e > 40 ? 100 : 200;
  if (genre !== "tipping") for (let v = -1000; v <= 1200; v += pas) {
    ligne([[cx - v * e, 0], [cx - v * e, h]], T.grille, 0.8); ligne([[0, cy - v * e], [w, cy - v * e]], T.grille, 0.8);
  }

  // ---- zones
  if (genre === "simulation" && pilote.espace.afficher) for (const o of pilote.espace.cellules) {
    g.fillStyle = o.n === 2 ? "rgba(37,99,235,.30)" : "rgba(34,184,207,.20)";
    g.fillRect(cx - (o.y + 5) * e, cy - (o.x + 5) * e, 10 * e + 0.4, 10 * e + 0.4);
  }
  if (genre === "prediction") {
    for (const [l, k] of [[state.nuage.bloque, "rgba(249,115,22,.30)"], [state.nuage.sur, "rgba(37,99,235,.45)"]]) { g.fillStyle = k; for (const o of l) { const [a, b] = P(o.x, o.y); g.fillRect(a - 1.5, b - 1.5, 3, 3); } }
    rect(sol + 40, sol + 140, rv.dAv + 100, rv.dAv + 200, "rgba(16,185,129,.22)");
    ligne([P(sol + 40, rv.dAv + 100), P(sol + 140, rv.dAv + 100), P(sol + 140, rv.dAv + 200), P(sol + 40, rv.dAv + 200), P(sol + 40, rv.dAv + 100)], K.ok, 1.5);
    const y = rv.dAv + rv.objD;
    if (rv.objZPlat > 1) rect(sol, sol + rv.objZPlat, y - 32, y + 32, K.cote);
    rect(sol + rv.objZPlat, sol + rv.objZPlat + 80, y - 15, y + 15, "rgba(249,115,22,.75)");
  }

  // ---- sol, rover, base du bras
  ligne([P(sol, y0 - 400), P(sol, y1 + 400)], K.cote, 1.5);
  if (surRover) {
    const X = (a, b, ya, yb, k) => rect(sol + a, sol + b, yR(ya), yR(yb), k);
    X(105, 113, -298, 121, K.plaque); X(105, 113, 129, 262, K.plaque);
    for (const a of [ROVER_GEO.axleFrontX, ROVER_GEO.axleRearX]) {
      const o = P(sol + 76, yR(a)); ligne([o, P(sol + 105, yR(a))], K.roue, 3);
      g.beginPath(); g.arc(...o, 76 * e, 0, 7); g.fillStyle = T.nom === "dark" ? "rgba(140,151,171,.18)" : "rgba(89,97,110,.12)"; g.fill(); g.strokeStyle = K.roue; g.lineWidth = 2.5; g.stroke();
      g.beginPath(); g.arc(...o, 9 * e, 0, 7); g.fillStyle = K.roue; g.fill();
    }
    if (complet) for (const [s, X] of [["AV", ROVER_GEO.axleFrontX], ["AR", ROVER_GEO.axleRearX]]) { const o = P(sol + 76, yR(X) - 40); texte(s, o[0], o[1], K.roue, "600 11px Roboto, sans-serif"); }
  }
  rect(-p.h0, -p.h0 + 7, -119.5, 75.5, K.cote); rect(-p.h0 + 7, -21, -26, 26, T.nom === "dark" ? "rgba(158,171,195,.3)" : "rgba(86,99,125,.25)");

  // ---- trajet et consigne (contrôle du bras)
  if (genre === "simulation") {
    if (pilote.onglet === "trajet") {
      for (const s of pilote.apercu || []) ligne([P(s.a.x, s.a.y), P(s.b.x, s.b.y)], s.ok ? K.ok : K.err, 2);
      pilote.points.forEach((o, i) => { const [a, b] = P(o.xm, o.ym); g.beginPath(); g.arc(a, b, 3.5, 0, 7); g.fillStyle = T.encre; g.fill(); texte(i + 1, a + 9, b - 9, T.encre, "600 11px Roboto, sans-serif"); });
    }
    if (pilote.objets.fantome.visible) { const f = pointsDe(pilote.cmd); ligne([f.O, f.A, f.B, f.M].map(o => P(o.x, o.y)), "#f97316", 1.5, [5, 4]); }
  }

  // ---- repère (O, x, y) et projections de M
  const O = P(0, 0);
  if (complet) {
    ligne([P(-40, 0), P(p.L1 + 70, 0)], K.cote, 0.8); ligne([P(0, -p.a - 60), P(0, Math.max(m.M.y, 100) + 30)], K.cote, 0.8);
    ligne([P(m.M.x, m.M.y), P(m.M.x, 0)], K.cote, 1, [4, 4]); ligne([P(m.M.x, m.M.y), P(0, m.M.y)], K.cote, 1, [4, 4]);
  }
  // ---- bras
  const l = complet ? 3.2 : 2.4, S = Object.fromEntries([..."OAIJBM"].map(k => [k, P(m[k].x, m[k].y)]));
  ligne([S.O, S.I], K[4], l); ligne([S.I, S.J], K[5], l); ligne([S.J, S.A], K[4], l); ligne([S.A, S.B], K[2], l); ligne([S.O, S.A], K[1], l); ligne([S.B, S.M], K[3], l);
  const milieu = (a, b, u = 0.5) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  if (complet) for (const [a, b, k] of [["O", "A", 1], ["A", "B", 2], ["B", "M", 3]]) pointe(milieu(S[a], S[b], 0.66), Math.atan2(S[b][1] - S[a][1], S[b][0] - S[a][0]), K[k], 10);
  for (const [k, n] of [["O", 1], ["A", 1], ["B", 3], ["J", 5], ["I", 4]]) {
    g.beginPath(); g.arc(...S[k], complet ? 6.5 : 3.5, 0, 7); g.fillStyle = T.fond; g.fill(); g.strokeStyle = K[n]; g.lineWidth = 2; g.stroke();
    if (complet) { g.beginPath(); g.arc(...S[k], 1.8, 0, 7); g.fillStyle = T.encre; g.fill(); }
  }
  g.beginPath(); g.arc(...S.M, complet ? 5 : 4, 0, 7); g.fillStyle = K[3]; g.fill();
  if (!complet) return;

  fleche(O, P(62 / Math.max(e, 0.6), 0), K.axe, 2); fleche(O, P(0, 62 / Math.max(e, 0.6)), K.axe, 2);
  const fx = P(62 / Math.max(e, 0.6), 0), fy = P(0, 62 / Math.max(e, 0.6));
  vecteur("x", fx[0] + 13, fx[1] + 4, K.axe); vecteur("y", fy[0] + 4, fy[1] + 18, K.axe);

  // ---- angles, à partir des directions du schéma
  const dx = direction({ x: 0, y: 0 }, { x: 1, y: 0 }), d1 = direction(m.O, m.A), d2 = direction(m.A, m.B), d3 = p.L3 > 0 ? direction(m.B, m.M) : d2, dI = direction(m.O, m.I), dH = direction({ x: 0, y: 0 }, { x: 0, y: -1 });
  const prolonge = (o, a, r) => ligne([o, [o[0] + r * Math.cos(a), o[1] + r * Math.sin(a)]], K.cote, 1, [4, 4]);
  const ra = clamp(p.L1 * e * 0.45, 34, 95), rb = clamp(p.L2 * e * 0.2, 26, 48), t2 = 90 - q[1] - q[0], phi = deg(m.phi);
  prolonge(S.A, d1, rb + 14); prolonge(S.B, d2, rb + 14); prolonge(O, dI, p.a * e + 34); prolonge(O, dH, p.a * e + 34);
  arc(O, dx, d1, ra, `θ₁ = ${q[0].toFixed(1)}°`, K[1]);
  arc(S.A, d1, d2, rb, `θ₂ = ${t2.toFixed(1)}°`, K[2]);
  arc(S.B, d2, d3, rb, `θ₃ = ${q[2].toFixed(1)}°`, K[3]);
  arc(O, dH, dI, p.a * e + 24, `θ₄ = ${q[1].toFixed(1)}°`, K[4]);

  // ---- noms des points, numéros des pièces, longueurs
  const nom = (k, ex, ey) => texte(k, S[k][0] + ex, S[k][1] + ey, T.encre, math);
  nom("A", -2, -18); nom("J", 15, -10); nom("B", 4, -18); nom("I", 4, 17); nom("O", 12, 15); nom("M", -14, 13);
  const piece = (n, a, b, cote_, u, longueur) => {
    const o = milieu(S[a], S[b], u), d = Math.hypot(S[b][0] - S[a][0], S[b][1] - S[a][1]) || 1, v = [-(S[b][1] - S[a][1]) / d * cote_, (S[b][0] - S[a][0]) / d * cote_], f = [o[0] + v[0], o[1] + v[1]];
    ligne([o, f], K.cote, 1); g.beginPath(); g.arc(...f, 9, 0, 7); g.fillStyle = K[n]; g.fill();
    g.font = "700 11px Roboto, sans-serif"; g.textAlign = "center"; g.fillStyle = T.fond; g.fillText(n, f[0], f[1] + 0.5);
    if (genre === "prediction" && longueur) texte(longueur, f[0] + (v[0] < 0 ? -13 : 13), f[1], K[n], "600 12px Roboto, sans-serif", v[0] < 0 ? "right" : "left");
  };
  piece(1, "O", "A", -26, 0.75, `L₁ = ${p.L1}`); piece(2, "A", "B", 26, 0.6, `L₂ = ${p.L2}`); piece(3, "B", "M", 26, 0.5, `L₃ = ${p.L3}`); piece(4, "O", "I", 26, 0.6, `a = ${p.a}`); piece(5, "I", "J", 24, 0.5);
  if (genre === "prediction") {
    cote(P(-p.h0, -95), P(0, -95), `h₀ = ${p.h0}`, 0);
    cote(P(sol, rv.dAv), P(sol, rv.dAv + rv.objD), `D = ${rv.objD}`, -20); cote(P(sol, 0), P(sol, rv.dAv), `d_av = ${rv.dAv}`, -20);
  } else if (genre === "simulation") {
    texte(`y = ${m.M.y.toFixed(0)}`, S.M[0], O[1] + 14, K.axe, "600 12px Roboto, sans-serif"); texte(`x = ${m.M.x.toFixed(0)}`, O[0] + 8, S.M[1], K.axe, "600 12px Roboto, sans-serif", "left");
  }

  // ---- stabilité
  const s = state.stabAffichee || state.lastStability;
  if (genre === "tipping" && s) {
    const av = yR(ROVER_GEO.axleFrontX), ar = yR(ROVER_GEO.axleRearX), z = yR(s.zmpX), G = P(sol + s.cog.y, yR(s.cog.x)), Pz = P(sol, z), etat = s.stable ? K.ok : K.err;
    ligne([G, Pz], etat, 1.5, [6, 4]); fleche(G, [G[0], G[1] + 44], K.G, 2.2);
    texte(`G · ${s.mTot.toFixed(1)} kg`, G[0] + 12, G[1] - 11, K.G, "600 12px Roboto, sans-serif", "left");
    g.beginPath(); g.arc(...G, 5.5, 0, 7); g.fillStyle = K.G; g.fill();
    g.beginPath(); g.arc(...Pz, 4.5, 0, 7); g.fillStyle = etat; g.fill();
    const signe = v => `${v >= 0 ? "+" : ""}${v.toFixed(0)}`, sens = dir === 1 ? -1 : 1;
    cote(P(sol, z), P(sol, av), `AV ${signe(s.margAv)} mm`, 22 * sens, s.margAv > 0 ? K.ok : K.err); cote(P(sol, z), P(sol, ar), `AR ${signe(s.margAr)} mm`, -22 * sens, s.margAr > 0 ? K.ok : K.err);
    for (const [y, n] of [[av, s.nFL + s.nFR], [ar, s.nRL + s.nRR]]) { const a = P(sol, y), b = P(sol + clamp(n * 0.9, 12, 90) / e * 0.6, y); fleche(a, b, "#0284c7", 2.4); texte(n < 0 ? "LÈVE" : `${n.toFixed(0)} N`, b[0], b[1] - 9, "#0284c7", "600 11px Roboto, sans-serif"); }
    texte(`Pente ${state.mass.slopePct} % (${deg(beta).toFixed(1)}°)`, w - 12, h - marge.b + 48, T.encre, "600 12px Roboto, sans-serif", "right");
    cote(P(-p.h0, 0), P(-p.h0, rv.dAv), `d_av = ${rv.dAv}`, -24);
  }
  if (w > 620 && h > 440) figureDeCalcul(w - 92, marge.h + 78, 62, { dx, d1, d2, d3 }, { ligne, fleche, arc, vecteur, texte }, K, T, g);
}

/** Figure de calcul : bases (x, y), (x1, y1), (x2, y2), (x3, y3) en vraie orientation. */
function figureDeCalcul(cx, cy, r, d, o, K, T, g) {
  g.fillStyle = T.fond; g.strokeStyle = T.grille; g.lineWidth = 1; g.beginPath(); g.rect(cx - r - 25, cy - r - 25, 2 * r + 50, 2 * r + 50); g.fill(); g.stroke();
  const bases = [["", d.dx, K.axe, 1], ["₁", d.d1, K[1], 0.92], ["₂", d.d2, K[2], 0.84], ["₃", d.d3, K[3], 0.76]];
  for (const [i, a, k, f] of bases) for (const [n, da] of [["x", 0], ["y", -Math.PI / 2]]) {
    const u = [Math.cos(a + da), Math.sin(a + da)], l = r * f;
    g.globalAlpha = n === "x" ? 1 : 0.55; o.fleche([cx, cy], [cx + u[0] * l, cy + u[1] * l], k, 1.4); g.globalAlpha = 1;
    o.vecteur(n + i, cx + u[0] * (l + 13), cy + u[1] * (l + 13) + 3, k);
  }
}
function clicVue2D(e) {
  if (state.appMode !== "simulation") return;
  const k = e.currentTarget.repere, xm = Math.round(k.xm(e.offsetY)), ym = Math.round(k.ym(e.offsetX));
  if (pilote.onglet === "trajet") return ajouterPoint({ xm, ym });
  if (pilote.onglet !== "coord") ouvrirOngletBras("coord");
  choisirCible(xm, ym);
}
