"use strict";
/* Suspension : l'essieu avant pivote de ±15° autour de l'axe longitudinal, l'essieu arrière est fixé au châssis.
   1. Calcul statique : appui des 4 roues sur le terrain et charge par roue.
   2. Calcul dynamique du passage sur la bosse : inerties, élasticité des roues, chocs, décollage.
   3. Bilan de tous les points à vérifier.
   Ordre des roues partout : AV-G, AV-D, AR-G, AR-D (gauche et droite vues du rover, avant = +X). */
const ROUES = ["AV-G", "AV-D", "AR-G", "AR-D"];
const VOIE = 387.6, ALPHA_MAX = 15 * Math.PI / 180;   // écart entre roues gauche et droite (mm), butée du pivot
const NOMS_ETAPES = ["", "départ", "rampe", "passage étroit", "saisie", "dépôt"];
const yawMission = () => state.rover.dir === 1 ? 0 : Math.PI;   // le côté du bras passe toujours devant

/** Déplacement du sol (dx, dz) ramené dans le repère du rover. */
const versRover = (dx, dz, yaw) => [dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw)];

// Roues mecanum, galets en X (relevé dans la CAO) : au sol, l'axe du galet suit (1, s) et la roue fournit R·ω = vx + s·vz là où elle touche.
// x vers l'avant, z vers la droite, lacet positif vers la gauche.
const GALETS = { fl: 1, fr: -1, rl: -1, rr: 1 };
/** Fait tourner les 4 roues pour un déplacement du sol (dx, dz) et une rotation dyaw du rover. */
function tournerRoues(dx, dz, yaw, dyaw = 0) {
  const [a, b] = versRover(dx, dz, yaw), R = ROVER_GEO.wheelRadius;
  for (const k in GALETS) {
    const x = k[0] === "f" ? ROVER_GEO.axleFrontX : ROVER_GEO.axleRearX, z = k[1] === "l" ? -ROVER_GEO.trackHalfZ : ROVER_GEO.trackHalfZ;
    state.mission.wheelAngles[k] -= ((a + dyaw * z) + GALETS[k] * (b - dyaw * x)) / R;
  }
}

/** Hauteur à laquelle une roue de rayon 76 mm se pose, centre en (x, z), en roulant dans la direction (c, s). */
function appuiRoue(x, z, c, s) {
  const R = ROVER_GEO.wheelRadius;
  let h = getArenaGroundHeight(x, z);
  for (let d = -45; d <= 45; d += 9) h = Math.max(h, getArenaGroundHeight(x + d * c, z - d * s) + Math.sqrt(R * R - d * d) - R);
  return h;
}
/** Hauteur d'appui des 4 roues. obstacle : { mode: "fl" | "fr", h } posé sous une roue avant. */
function solSousRoues(x, z, yaw, obstacle, terrain = true) {
  const c = Math.cos(yaw), s = Math.sin(yaw), T = ROVER_GEO.trackHalfZ, L = ROVER_GEO.wheelbase;
  let h = [0, 0, 0, 0], pente = 0;
  if (terrain) for (let n = 0; n < 2; n++) {             // 2e passage : le tangage recule un peu les centres des roues
    const recul = ROVER_GEO.wheelRadius * Math.sin(pente), k = Math.cos(pente);
    h = [[ROVER_GEO.axleFrontX, -T], [ROVER_GEO.axleFrontX, T], [ROVER_GEO.axleRearX, -T], [ROVER_GEO.axleRearX, T]]
      .map(([X, b]) => { const a = X * k - recul; return appuiRoue(x + a * c + b * s, z - a * s + b * c, c, s); });
    pente = Math.asin(clamp((h[0] + h[1] - h[2] - h[3]) / 2 / L, -1, 1));
  }
  if (obstacle && obstacle.mode === "fl") h[0] += obstacle.h;
  if (obstacle && obstacle.mode === "fr") h[1] += obstacle.h;
  return h;
}

/** Position d'équilibre du rover sur 4 hauteurs de sol. bloque = pivot grippé.
    Si le pivot ne peut plus suivre, le châssis repose sur 3 roues et la quatrième se lève. */
function equilibre(h, bras, bloque) {
  const L = ROVER_GEO.wheelbase, besoin = Math.asin(clamp((h[0] - h[1]) / VOIE, -1, 1)) - Math.asin(clamp((h[2] - h[3]) / VOIE, -1, 1));
  const alpha = bloque ? 0 : clamp(besoin, -ALPHA_MAX, ALPHA_MAX), d = VOIE / 2 * Math.sin(alpha);
  const av = [h[0] - d, h[1] + d];                       // hauteurs avant, ramenées dans le plan du châssis
  const mAv = (av[0] + av[1]) / 2, mAr = (h[2] + h[3]) / 2;
  const stabilite = tangage => computeStabilityAnalysis({ ...bras, slopePct: Math.tan(tangage) * 100, brakeAcc: 0 });
  const g0 = stabilite(Math.asin(clamp((mAv - mAr) / L, -1, 1)));
  const tau = (av[0] - av[1]) - (h[2] - h[3]), x = clamp(g0.zmpX, ROVER_GEO.axleRearX, ROVER_GEO.axleFrontX);
  const poser = (mAv, mAr, ecart, leve, vide) => {
    const roulis = Math.asin(clamp(ecart / VOIE, -1, 1)), tangage = Math.asin(clamp((mAv - mAr) / L, -1, 1)), stab = leve < 0 ? g0 : stabilite(tangage);
    return { alpha, besoin, roulis, tangage, y: mAr - ROVER_GEO.axleRearX / L * (mAv - mAr) + ROVER_GEO.wheelRadius * (1 - Math.cos(tangage)), leve, vide,
      butee: !bloque && Math.abs(besoin) >= ALPHA_MAX - 1e-4, stab, charges: chargesRoues(stab, roulis, alpha, leve, bloque) };
  };
  if (Math.abs(besoin - alpha) < 1e-4 || Math.abs(tau) < 0.3) return poser(mAv, mAr, h[2] - h[3], -1, 0);
  // Le châssis tient sur la diagonale des 2 roues hautes et penche du côté du centre de gravité : 3e roue d'appui
  const zDiag = VOIE / 2 * (2 * (ROVER_GEO.axleFrontX - x) / L - 1) * Math.sign(tau);
  const eAr = h[2] - h[3], eAv = av[0] - av[1], vide = Math.abs(tau);
  const surArriere = () => poser(tau > 0 ? av[0] - eAr / 2 : av[1] + eAr / 2, mAr, eAr, tau > 0 ? 1 : 0, vide);
  const surAvant = () => poser(mAv, tau > 0 ? h[3] + eAv / 2 : h[2] - eAv / 2, eAv, tau > 0 ? 2 : 3, vide);
  const essais = (tau > 0 ? g0.cog.z < zDiag : g0.cog.z > zDiag) ? [surArriere, surAvant] : [surAvant, surArriere];
  const premier = essais[0]();
  if (Math.min(...premier.charges) >= -1e-6) return premier;
  const second = essais[1]();                            // une roue d'appui tirerait vers le bas : c'est l'autre position
  return Math.min(...second.charges) >= -1e-6 ? second : premier;
}

/** Charge verticale de chaque roue (N). Pivot libre : le roulis du châssis est repris par les roues arrière seules. */
function chargesRoues(stab, roulis, alpha, leve, bloque) {
  const av = stab.nFL + stab.nFR, ar = stab.nRL + stab.nRR, N = av + ar, lateral = N * Math.sin(roulis), yp = ROVER_GEO.pivotAxisY;
  const M = N * stab.cog.z + lateral * stab.cog.y;       // moment qui charge la droite
  if (leve < 0 && !bloque) {
    const dAr = (M - lateral * av / N * yp) / VOIE, dAv = av * Math.sin(roulis + alpha) * yp / VOIE;
    return [av / 2 - dAv, av / 2 + dAv, ar / 2 - dAr, ar / 2 + dAr];
  }
  if (leve < 0) return [av / 2 - M / VOIE * av / N, av / 2 + M / VOIE * av / N, ar / 2 - M / VOIE * ar / N, ar / 2 + M / VOIE * ar / N];
  // Trois appuis : la roue seule de son essieu porte tout cet essieu, l'autre essieu équilibre le roulis
  const c = [0, 0, 0, 0], seule = leve ^ 1, essieu = leve < 2 ? av : ar, autre = leve < 2 ? ar : av, i = leve < 2 ? 2 : 0;
  c[seule] = essieu;
  const reste = M - essieu * (seule % 2 ? 1 : -1) * VOIE / 2;
  c[i] = autre / 2 - reste / VOIE; c[i + 1] = autre / 2 + reste / VOIE;
  return c;
}

/** Distance mini entre les roues avant et la plaque arrière quand le pivot tourne de a. */
function jeuRoueChassis(a) {
  const D = window.CHASSIS_DRAGON;
  if (!D) return null;
  const c = Math.cos(a), s = Math.sin(a), yp = ROVER_GEO.pivotAxisY, zp = ROVER_GEO.pivotAxisZ, R = ROVER_GEO.wheelRadius;
  const faces = [[56, 165.9], [R, 170.2]];   // face intérieure de la roue CAO : [rayon, distance à l'axe du rover]
  let mini = 1e9;
  for (const [X, Z] of D.arriere) {
    if (X < 60) continue;
    for (const Y of [105, 109, 113]) {
      const y = yp + (Y - yp) * c + (Z - zp) * s, z = zp - (Y - yp) * s + (Z - zp) * c;      // point vu de l'essieu avant
      const r = Math.hypot(X - ROVER_GEO.axleFrontX, y - R);
      for (const [rayon, face] of faces) mini = Math.min(mini, Math.hypot(Math.max(0, r - rayon), Math.max(0, face - Math.abs(z))));
    }
  }
  return mini;
}

/** Garde au sol sous les 4 moteurs, points les plus bas du châssis (43 mm au-dessus du sol plat). */
function gardeAuSol(x, z, yaw, e) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let mini = 1e9;
  for (const [X, roulis] of [[ROVER_GEO.axleFrontX, e.roulis + e.alpha], [ROVER_GEO.axleRearX, e.roulis]]) for (const Z of [-174, -112, -50, 50, 112, 174])
    mini = Math.min(mini, e.y + 43 + X * Math.sin(e.tangage) - Z * Math.sin(roulis) - getArenaGroundHeight(x + X * c + Z * s, z - X * s + Z * c));
  return mini;
}

// ------------------------------------------------------------ calcul dynamique
/* Mouvements calculés : hauteur y de l'axe du pivot, tangage p, roulis r du châssis, roulis f de l'essieu avant.
   Chaque roue est un ressort amorti qui pousse mais ne tire jamais : elle peut donc décoller. Unités SI. */
const VITESSE_LENTE = 0.10, AMORTISSEMENT = 0.15, FROTTEMENT_PIVOT = 0.05;   // m/s, taux d'amortissement, N·m
const PASSAGE = { x0: 560, x1: 1460, pas: 2 };           // trajet du rover (mm) qui fait passer les 4 roues sur la bosse de la rampe

/** Masses de la CAO (ramenées à la masse réglée) et du bras replié, puis matrice d'inertie inversée. */
function modeleDynamique() {
  const yp = ROVER_GEO.pivotAxisY, P = roverCadCoG.pieces, total = P.reduce((s, o) => s + o.m, 0), k = state.mass.mRover / total;
  const bras = getStabilityComponents({ ...getArmFoldedAngles(), includeObj: false }).slice(1);
  const masses = [...P.map(o => ({ ...o, m: o.m * k })), ...bras].map(o => ({ m: o.m, x: o.x / 1000, y: (o.y - yp) / 1000, z: o.z / 1000, av: !!o.av }));
  const A = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), S = { m: 0, mx: 0, my: 0, z: [0, 0], y: [0, 0] };
  for (const { m, x, y, z, av } of masses) {
    const v = [1, x, av ? 0 : -z, av ? -z : 0], lat = [0, 0, av ? 0 : y, av ? y : 0];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) A[i][j] += m * (v[i] * v[j] + lat[i] * lat[j] + (i === 1 && j === 1 ? y * y : 0));
    S.m += m; S.mx += m * x; S.my += m * y; S.z[+av] += m * z; S.y[+av] += m * y;
  }
  return { ...S, inverse: inverser(A) };
}
function inverser(A) {
  const n = A.length, M = A.map((l, i) => [...l, ...l.map((_, j) => +(i === j))]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i]; for (let j = 0; j < 2 * n; j++) M[i][j] /= d;
    for (let k = 0; k < n; k++) if (k !== i) { const c = M[k][i]; for (let j = 0; j < 2 * n; j++) M[k][j] -= c * M[i][j]; }
  }
  return M.map(l => l.slice(n));
}
/** Hauteurs d'appui des 4 roues tout au long du passage : bosse de la rampe, ou cale à arête vive sur sol plat. */
function profilBosse() {
  const l = []; for (let x = PASSAGE.x0; x <= PASSAGE.x1; x += PASSAGE.pas) l.push(solSousRoues(x, 0, yawMission(), null));
  return l;
}
function profilCale(h) {
  const R = ROVER_GEO.wheelRadius, dir = state.rover.dir, l = [], bord = 1010, demi = 75;
  const hauteur = X => { const d = Math.max(0, Math.abs(X - bord) - demi); return d >= R ? 0 : Math.max(0, h + Math.sqrt(R * R - d * d) - R); };
  for (let x = PASSAGE.x0; x <= PASSAGE.x1; x += PASSAGE.pas) l.push([hauteur(x + dir * ROVER_GEO.axleFrontX), 0, hauteur(x + dir * ROVER_GEO.axleRearX), 0]);
  return l;
}
/** Passage à la vitesse v (m/s). Renvoie le résumé, et les images du mouvement si on les demande. */
function simulerPassage(modele, profil, v, raideur, images = false) {
  const yp = ROVER_GEO.pivotAxisY / 1000, g = 9.81, dt = 2.5e-4, X = [ROVER_GEO.axleFrontX, ROVER_GEO.axleFrontX, ROVER_GEO.axleRearX, ROVER_GEO.axleRearX].map(a => a / 1000);
  const T = VOIE / 2000, Z = [-T, T, -T, T], k = raideur * 1000, c = 2 * AMORTISSEMENT * Math.sqrt(k * modele.m / 4), bloque = state.suspension.pivotBloque;
  const { inverse: I, m, mx, my } = modele, L = ROVER_GEO.wheelbase / 1000, h = [0, 0, 0, 0], F = [0, 0, 0, 0], avant = [0, 0, 0, 0];
  const lire = s => { const i = Math.min(profil.length - 2, Math.floor(s)), u = Math.min(1, s - i); for (let n = 0; n < 4; n++) h[n] = (profil[i][n] + (profil[i + 1][n] - profil[i][n]) * u) / 1000; };
  lire(0);
  const pente = (h[0] + h[1] - h[2] - h[3]) / 2 / L;
  const q = [yp + (h[2] + h[3]) / 2 - X[2] * pente - m * g / 4 / k, pente, 0, 0], u = [0, 0, 0, 0], G = [0, 0, 0, 0];
  const res = { vide: 0, roue: -1, duree: 0, alpha: 0, chargeMin: 1e9, chargeMax: 0, courbe: [], images: [] };
  const attente = 0.5, fin = attente + (PASSAGE.x1 - PASSAGE.x0) / 1000 / v, enLAir = [0, 0, 0, 0];
  const pasImage = Math.round(1 / 60 / dt), pasCourbe = Math.max(1, Math.round((fin - attente) / dt / 240));
  let minCourbe = 1e9, parti = false;
  for (let n = 0, t = 0; t < fin; n++, t += dt) {
    const s = Math.max(0, t - attente) * v * 1000; lire(s / PASSAGE.pas);
    const actif = t >= attente;
    if (actif && !parti) {                                // le rover arrive déjà lancé sur la rampe
      const [a, b] = profil, k = v / PASSAGE.pas, d = i => (b[i] - a[i]) * k;
      parti = true; u[1] = (d(0) + d(1) - d(2) - d(3)) / 2 / L; u[0] = (d(2) + d(3)) / 2 - X[2] * u[1];
    }
    G[0] = -m * g; G[1] = -g * (mx - my * q[1]); G[2] = g * (modele.z[0] + modele.y[0] * q[2]); G[3] = g * (modele.z[1] + modele.y[1] * q[3]);
    for (let i = 0; i < 4; i++) {
      const a = i < 2 ? 3 : 2, centre = q[0] + X[i] * q[1] - Z[i] * q[a] - yp, e = h[i] - centre;     // e > 0 : roue écrasée
      const vit = u[0] + X[i] * u[1] - Z[i] * u[a], vSol = n ? (h[i] - avant[i]) / dt : 0;
      avant[i] = h[i];
      const f = e > 0 ? Math.max(0, k * e + c * (vSol - vit)) : 0;
      F[i] = f; G[0] += f; G[1] += f * (X[i] + yp * q[1]); G[a] += f * (yp * q[a] - Z[i]);
      if (actif) {
        if (e < -3e-4) { enLAir[i] += dt; if (-e * 1000 > res.vide) { res.vide = -e * 1000; res.roue = i; } res.duree = Math.max(res.duree, enLAir[i]); } else enLAir[i] = 0;
        if (f < minCourbe) minCourbe = f; if (f < res.chargeMin) res.chargeMin = f; if (f > res.chargeMax) res.chargeMax = f;
      }
    }
    const al = q[3] - q[2], va = u[3] - u[2];             // pivot : frottement, butée à ±15° ou blocage
    let C = FROTTEMENT_PIVOT * Math.tanh(va / 0.02);
    if (bloque) C += 2000 * al + 8 * va; else if (Math.abs(al) > ALPHA_MAX) C += 2000 * (al - Math.sign(al) * ALPHA_MAX) + 8 * va;
    G[3] -= C; G[2] += C;
    for (let i = 0; i < 4; i++) u[i] += dt * (I[i][0] * G[0] + I[i][1] * G[1] + I[i][2] * G[2] + I[i][3] * G[3]);
    if (!actif) for (let i = 0; i < 4; i++) u[i] *= 0.997;   // le rover se pose avant de partir
    for (let i = 0; i < 4; i++) q[i] += dt * u[i];
    if (!actif) continue;
    res.alpha = Math.max(res.alpha, Math.abs(al));
    if (n % pasCourbe === 0) { res.courbe.push({ x: s, n: minCourbe }); minCourbe = 1e9; }
    if (images && n % pasImage === 0) {
      const vides = [0, 1, 2, 3].map(i => (q[0] + X[i] * q[1] - Z[i] * q[i < 2 ? 3 : 2] - yp - h[i]) * 1000), vide = Math.max(...vides), leve = vide > 0.3 ? vides.indexOf(vide) : -1;
      res.images.push({ x: PASSAGE.x0 + s, alpha: al, roulis: q[2], tangage: q[1], y: (q[0] - yp * Math.cos(q[1]) * Math.cos(q[2])) * 1000, leve, vide: Math.max(0, vide), charges: [...F], butee: Math.abs(al) >= ALPHA_MAX - 1e-3 });
    }
  }
  return res;
}

/** Les vérifications à faire sur le terrain, faites ici par le calcul : lent, normal, frottement des roues. */
const essai = { cle: "", lignes: [], lent: null, normal: null };
function analyserDynamique() {
  const S = state.suspension, v = state.mission.roverSpeedMs, M = modeleDynamique(), bosse = profilBosse(), K = S.raideur, l = [];
  const ajouter = (etat, nom, valeur, conseil = "") => l.push({ etat, nom, valeur, conseil }), n1 = (x, d = 1) => x.toFixed(d).replace(".", ",");
  const lent = simulerPassage(M, bosse, VITESSE_LENTE, K, true), normal = simulerPassage(M, bosse, v, K, true);
  for (const [nom, vit, o] of [["Passage lent", VITESSE_LENTE, lent], ["Vitesse normale", v, normal]])
    ajouter(o.vide ? "err" : o.chargeMin < 5 ? "warn" : "ok", `${nom} (${n1(vit, 2)} m/s), bosse de ${ARENA.bumpH} mm`, o.vide ? `${ROUES[o.roue]} décolle de ${n1(o.vide)} mm pendant ${n1(o.duree, 2)} s` : `4 roues au sol, au moins ${n1(o.chargeMin, 0)} N par roue`,
      o.vide && S.pivotBloque ? "Le pivot ne tourne plus : vérifier l'axe, les paliers et le serrage." : "");
  const extremes = [K / 2, K * 2].map(k => simulerPassage(M, bosse, v, k));
  if (extremes.some(o => !o.vide !== !normal.vide)) ajouter("warn", `Roues de ${K / 2} à ${K * 2} N/mm`, "le résultat change", "Mesurer la raideur d'une roue et la saisir dans les réglages.");
  else ajouter("info", `Roues de ${K / 2} à ${K * 2} N/mm`, "même résultat");

  if (!S.pivotBloque) {
    let bas = v, haut = 0;
    for (let x = Math.max(0.5, v); x <= 3; x += 0.25) { if (simulerPassage(M, bosse, x, K).vide) { haut = x; break; } bas = x; }
    if (haut && haut > bas) for (let i = 0; i < 4; i++) { const x = (bas + haut) / 2; if (simulerPassage(M, bosse, x, K).vide) haut = x; else bas = x; }
    if (!normal.vide) ajouter(haut && bas < 0.5 ? "warn" : "info", "Vitesse maxi sans décollage", haut ? `${n1(bas)} m/s` : "plus de 3 m/s");
  }
  const h = S.bumpH || 24;
  if (h < ROVER_GEO.wheelRadius) {
    const o = simulerPassage(M, profilCale(h), v, K);
    ajouter(o.vide ? "warn" : "ok", `Cale de ${h} mm à arête vive, à gauche`, o.vide ? `${ROUES[o.roue]} décolle de ${n1(o.vide)} mm pendant ${n1(o.duree, 2)} s` : "4 roues au sol", `Choc : jusqu'à ${n1(o.chargeMax, 0)} N sur une roue. Le calcul suppose que les roues arrivent à monter la cale.`);
  } else ajouter("err", `Cale de ${h} mm à arête vive`, "infranchissable", "Elle est aussi haute que l'axe des roues.");
  const a = Math.max(lent.alpha, normal.alpha); let jeu = 1e9;
  for (let i = -10; i <= 10; i++) jeu = Math.min(jeu, jeuRoueChassis(a * i / 10) ?? 1e9);
  if (jeu < 1e8) ajouter(jeu - S.jeuAxe <= 0 ? "err" : jeu - S.jeuAxe < 1.5 ? "warn" : "ok", "Frottement roue avant / plaque sur la bosse", jeu <= S.jeuAxe ? "la roue frotte" : `non, il reste ${n1(jeu - S.jeuAxe)} mm`, `Jeu de ${n1(jeu)} mm avec le pivot à ${n1(deg(a))}°, moins ${n1(S.jeuAxe)} mm de jeu d'axe et de flexion.`);
  Object.assign(essai, { lignes: l, lent, normal });
}
/** Courbe de la roue la moins chargée pendant les deux passages. */
function tracerCharge() {
  const c = document.getElementById("graphe-charge");
  if (!c.clientWidth || !essai.lent) return;
  const { g, w, h } = toile(c), T = couleursTheme(), G = 34, D = 10, H = 10, B = 24, series = [[essai.lent, "#d97706"], [essai.normal, "#2563eb"]];
  const haut = Math.max(10, Math.ceil(Math.max(...series.flatMap(([o]) => o.courbe.map(p => p.n))) / 10) * 10), long = PASSAGE.x1 - PASSAGE.x0, X = x => G + x / long * (w - G - D), Y = n => h - B - n / haut * (h - H - B);
  g.font = "11px Roboto, sans-serif"; g.textBaseline = "middle"; g.lineWidth = 1;
  for (let n = 0; n <= haut; n += 10) { g.strokeStyle = n ? T.grille : "#dc2626"; g.setLineDash(n ? [] : [4, 3]); g.beginPath(); g.moveTo(G, Y(n)); g.lineTo(w - D, Y(n)); g.stroke(); g.fillStyle = T.texte; g.textAlign = "right"; g.fillText(n, G - 5, Y(n)); }
  g.setLineDash([]); g.textAlign = "center"; g.fillText("Distance parcourue : 0 à 0,9 m", (G + w - D) / 2, h - B / 2);
  g.lineWidth = 2; g.lineJoin = "round";
  for (const [o, k] of series) { g.strokeStyle = k; g.beginPath(); o.courbe.forEach((p, i) => i ? g.lineTo(X(p.x), Y(p.n)) : g.moveTo(X(p.x), Y(p.n))); g.stroke(); }
  if (state.suspension.passage) { const x = X(state.mission.pose.x - PASSAGE.x0); g.strokeStyle = T.texte; g.lineWidth = 1; g.beginPath(); g.moveTo(x, H); g.lineTo(x, h - B); g.stroke(); }
}
function reglerDynamique(nom, valeur) {
  const v = parseFloat(valeur), bornes = { raideur: [5, 500], jeuAxe: [0, 10] }[nom];
  if (!Number.isNaN(v)) state.suspension[nom] = clamp(v, ...bornes);
  afficherReglagesDyn();
  try { localStorage.setItem("eguard_suspension", JSON.stringify({ raideur: state.suspension.raideur, jeuAxe: state.suspension.jeuAxe })); } catch (e) {}
}
function afficherReglagesDyn() {
  document.getElementById("num-raideur").value = state.suspension.raideur; document.getElementById("num-jeu-axe").value = state.suspension.jeuAxe;
}
function reprendreReglagesDyn() {
  try { const o = JSON.parse(localStorage.getItem("eguard_suspension")) || {}; for (const k of ["raideur", "jeuAxe"]) if (Number.isFinite(o[k])) reglerDynamique(k, o[k]); } catch (e) {}
}

// ------------------------------------------------------------ bilan
const bilan = { cle: "", courbe: [], lignes: [], etat: "ok" };
/** Distance entre le contour du rover et un obstacle rectangulaire (0 = contact), rover droit ou retourné. */
function jeuAvec(m, o) {
  const s = Math.cos(m.yaw) > 0 ? 1 : -1, a = m.x + s * ROVER_GEO.wheelOuterRearX, b = m.x + s * ROVER_GEO.hornFrontX, hz = ROVER_GEO.wheelOuterHalfZ;
  return Math.hypot(Math.max(o.x0 - Math.max(a, b), Math.min(a, b) - o.x1, 0), Math.max(o.z0 - m.z - hz, m.z - hz - o.z1, 0));
}
function analyserMission() {
  const S = state.suspension, bloque = S.pivotBloque, N = 500, courbe = [];
  const pire = { vide: { v: 0 }, alpha: { v: 0 }, charge: { v: 1e9 }, garde: { v: 1e9 }, marge: { v: 1e9 }, mur: { v: 1e9 }, objet: { v: 1e9 } };
  const noter = (k, v, mieux, plus) => { if (mieux(v, pire[k].v)) pire[k] = { v, ...plus }; };
  const max = (a, b) => a > b, min = (a, b) => a < b;
  for (let i = 0; i <= N; i++) {
    const m = computeMissionStateAtT(i / N), bras = { t1: m.t1, t4: m.t4, t3: m.t3, includeObj: m.carrying };
    const e = equilibre(solSousRoues(m.x, m.z, m.yaw), bras, bloque), ou = NOMS_ETAPES[m.step];
    courbe.push({ t: i / N, besoin: deg(e.besoin), vide: e.vide });
    noter("vide", e.vide, max, { ou, roue: ROUES[e.leve] }); noter("alpha", Math.abs(deg(e.besoin)), max, { ou });
    if (e.leve < 0) e.charges.forEach((c, k) => noter("charge", c, min, { ou, roue: ROUES[k] }));
    noter("garde", gardeAuSol(m.x, m.z, m.yaw, e), min, { ou }); noter("marge", Math.min(e.stab.margAv, e.stab.margAr), min, { ou });
    noter("mur", checkRoverArenaCollision(m.x, m.z, m.yaw).clearMm, min, { ou });
    for (const o of obstaclesArene(!m.carrying && !m.deposited, false)) noter("objet", jeuAvec(m, o), min, { ou });
  }
  const l = [], ajouter = (groupe, etat, nom, valeur, conseil = "") => l.push({ groupe, etat, nom, valeur, conseil });
  const niveau = (v, err, warn) => v < err ? "err" : v < warn ? "warn" : "ok", mm = v => `${v.toFixed(v < 10 ? 1 : 0)} mm`;

  // ---- suspension
  ajouter("s", pire.vide.v ? "err" : "ok", "Contact des 4 roues sur le parcours", pire.vide.v ? `${pire.vide.roue} levée de ${mm(pire.vide.v)} (${pire.vide.ou})` : "4/4 partout",
    pire.vide.v ? (bloque ? "Le pivot ne tourne plus : vérifier l'axe, les paliers et le serrage." : "Le débattement du pivot ne suffit pas pour ce parcours.") : "");
  ajouter("s", bloque ? "err" : niveau(ROVER_GEO.pivotMaxDeg - pire.alpha.v, 0, 3), "Angle du pivot", bloque ? `bloqué, il faudrait ${pire.alpha.v.toFixed(1)}°` : `${pire.alpha.v.toFixed(1)}° sur ${ROVER_GEO.pivotMaxDeg}° (${pire.alpha.ou})`);
  ajouter("s", pire.vide.v ? "err" : niveau(pire.charge.v, 0, 5), "Roue la moins chargée", pire.vide.v ? `${pire.vide.roue} : 0 N (${pire.vide.ou})` : `${pire.charge.roue} : ${pire.charge.v.toFixed(0)} N (${pire.charge.ou})`, !pire.vide.v && pire.charge.v < 5 ? "Presque plus d'appui : cette roue risque de patiner ou de se lever." : "");
  const hBosse = S.bumpH || 42, pli = getArmFoldedAngles();
  const essais = ["fl", "fr"].map(mode => equilibre(solSousRoues(0, 0, 0, { mode, h: hBosse }, false), { ...pli, includeObj: false }, bloque)), leve = essais.find(e => e.leve >= 0);
  ajouter("s", leve ? "err" : "ok", `Obstacle de ${hBosse} mm à gauche puis à droite`, leve ? `${ROUES[leve.leve]} levée de ${mm(leve.vide)}` : `4/4, pivot à ${Math.abs(deg(essais[0].alpha)).toFixed(1)}°`, leve && !bloque ? "Obstacle trop haut : le pivot est en butée." : "");
  if (!bloque) ajouter("s", "info", "Obstacle maxi avant la butée", mm(VOIE * Math.sin(ALPHA_MAX)));
  let jeu = 1e9; for (let a = -15; a <= 15; a++) jeu = Math.min(jeu, jeuRoueChassis(rad(a)) ?? 1e9);
  if (jeu < 1e8) ajouter("s", niveau(jeu, 0.5, 5), "Jeu entre roue avant et plaque arrière", mm(jeu), jeu < 5 ? "Jeu faible : un peu de flexion ou de jeu dans l'axe suffit pour frotter. Écarter les roues ou couper les coins de la plaque." : "");
  const choc = checkAssemblyInterferences().find(o => o.code === "BASE_PIVOT");
  ajouter("s", choc ? "err" : "ok", "Base du bras et pivot", choc ? "la base bloque le pivot" : "séparés", choc ? "Augmenter d_av à 171 mm ou plus." : "");
  ajouter("s", niveau(pire.garde.v, 5, 15), "Garde au sol sous les moteurs", `${mm(pire.garde.v)} (${pire.garde.ou})`, pire.garde.v < 15 ? "Un moteur passe très près du sol." : "");

  // ---- mission
  const poses = posesMission();
  ajouter("m", "ok", "Sens de marche", state.rover.dir === 1 ? "bras devant (avant du rover)" : "bras devant (arrière du rover)");
  ajouter("m", poses.saisie ? "ok" : "err", "Saisie de l'objet", poses.saisie ? "atteinte" : "hors de portée", poses.saisie ? "" : "Changer D, d_av ou les longueurs dans le Dimensionnement.");
  if (poses.saisie) ajouter("m", poses.depot ? "ok" : "warn", "Mouvements du bras", poses.depot ? "tous possibles" : "une position n'est pas possible", poses.depot ? "" : `À revoir : ${poses.refusees.join(", ")}.`);
  const support = state.rover.objZPlat > 1;
  ajouter("m", niveau(pire.objet.v, 1, 15), support ? "Distance mini au support" : "Distance mini à l'objet", mm(pire.objet.v), !poses.saisie ? "" : support ? "Après la saisie, le rover recule et contourne le support." : "L'objet est au sol : une fois saisi, la voie est libre.");
  ajouter("m", niveau(pire.mur.v, 1, 30), "Distance mini aux murs et bords", mm(pire.mur.v));
  ajouter("m", niveau(pire.marge.v, 0, 40), "Marge avant basculement", `${mm(pire.marge.v)} (${pire.marge.ou})`);
  bilan.courbe = courbe; bilan.lignes = l;
  bilan.etat = etatDe(l);
}
const etatDe = l => l.some(o => o.etat === "err") ? "err" : l.some(o => o.etat === "warn") ? "warn" : "ok";
const texteBilan = l => { const n = k => l.filter(o => o.etat === k).length; return n("err") ? `${n("err")} DÉFAUT${n("err") > 1 ? "S" : ""}` : n("warn") ? `${n("warn")} À SURVEILLER` : "AUCUN DÉFAUT"; };

function afficherBilan() {
  for (const [l, id] of [[essai.lignes, "bilan-dyn"], [bilan.lignes.filter(o => o.groupe === "s"), "bilan-susp"], [bilan.lignes.filter(o => o.groupe === "m"), "bilan-mission"]]) {
    const b = document.getElementById(id + "-badge"), e = etatDe(l);
    b.className = "badge badge-" + e; b.textContent = texteBilan(l);
    document.getElementById(id).innerHTML = l.map(o => `<li class="${o.etat}"><i aria-hidden="true">${{ ok: "✓", warn: "!", err: "✕", info: "i" }[o.etat]}</i><div><span>${o.nom}</span><b>${o.valeur}</b>${o.conseil ? `<small>${o.conseil}</small>` : ""}</div></li>`).join("");
  }
  tracerPivot(); tracerCharge();
}
/** Angle demandé au pivot sur tout le parcours, avec les butées et la position actuelle. */
function tracerPivot() {
  const c = document.getElementById("graphe-pivot");
  if (!c || !c.clientWidth || !bilan.courbe.length) return;
  const { g, w, h } = toile(c), T = couleursTheme(), G = 34, D = 10, H = 10, B = 24, X = t => G + t * (w - G - D), Y = a => H + (18 - a) / 36 * (h - H - B);
  g.font = "11px Roboto, sans-serif"; g.lineWidth = 1; g.textBaseline = "middle";
  for (const a of [-15, 0, 15]) { g.strokeStyle = a ? "#dc2626" : T.grille; g.setLineDash(a ? [4, 3] : []); g.beginPath(); g.moveTo(G, Y(a)); g.lineTo(w - D, Y(a)); g.stroke(); g.fillStyle = T.texte; g.textAlign = "right"; g.fillText(`${a}°`, G - 5, Y(a)); }
  g.setLineDash([]); g.textAlign = "center";
  [...MISSION_T0, 1].forEach((t, i, l) => { if (i === l.length - 1) return; if (i) { g.strokeStyle = T.grille; g.beginPath(); g.moveTo(X(t), H); g.lineTo(X(t), h - B); g.stroke(); } g.fillStyle = T.texte; g.fillText(i + 1, X((t + l[i + 1]) / 2), h - B / 2); });
  g.lineWidth = 2; g.lineJoin = "round";
  bilan.courbe.forEach((o, i, l) => { if (!i) return; g.strokeStyle = o.vide ? "#dc2626" : "#2563eb"; g.beginPath(); g.moveTo(X(l[i - 1].t), Y(l[i - 1].besoin)); g.lineTo(X(o.t), Y(o.besoin)); g.stroke(); });
  const t = state.mission.t, o = bilan.courbe[Math.round(t * (bilan.courbe.length - 1))];
  g.strokeStyle = T.texte; g.lineWidth = 1; g.beginPath(); g.moveTo(X(t), H); g.lineTo(X(t), h - B); g.stroke();
  g.beginPath(); g.arc(X(t), Y(o.besoin), 4.5, 0, 7); g.fillStyle = o.vide ? "#dc2626" : "#2563eb"; g.fill(); g.strokeStyle = T.fond; g.lineWidth = 2; g.stroke();
}
/** Appelé à chaque image dans le module Mission : refait le bilan si un réglage a changé. */
function suspensionTic() {
  const S = state.suspension, cle = JSON.stringify([state.params, state.rover, state.mass, S.pivotBloque, S.oscillating ? 0 : S.bumpH]);
  if (cle !== bilan.cle) { bilan.cle = cle; analyserMission(); afficherBilan(); }
  const cleDyn = `${cle}|${state.mission.roverSpeedMs}|${S.raideur}|${S.jeuAxe}`;
  if (cleDyn !== essai.cle && !S.passage) {              // calcul plus long : on attend que le réglage soit fini
    if (cleDyn !== essai.attendue) { essai.attendue = cleDyn; essai.depuis = performance.now(); }
    else if (performance.now() - essai.depuis > 250) { essai.cle = cleDyn; analyserDynamique(); afficherBilan(); }
  }
  const vue = `${state.mission.t}|${S.passage ? state.mission.pose.x : ""}|${document.documentElement.dataset.theme}|${document.getElementById("graphe-pivot").clientWidth}`;
  if (vue !== bilan.vue) { bilan.vue = vue; tracerPivot(); tracerCharge(); }
}

// ------------------------------------------------------------ commandes
function reglerPivot(bloque) {
  state.suspension.pivotBloque = bloque;
  document.getElementById("btn-pivot-libre").classList.toggle("active", !bloque);
  document.getElementById("btn-pivot-bloque").classList.toggle("active", bloque);
  if (state.appMode === "mission" && !state.mission.playing) replacerRover();
}
function replacerRover() {
  const p = state.mission.pose, S = state.suspension;
  applyRoverSuspensionAndPose(p.x, p.z, p.yaw, S.benchMode !== "off" ? { mode: S.benchMode, h: S.bumpH } : null);
}
/** Montre en 3D les deux passages calculés, lent puis normal, caméra sur le pivot. */
function testerSuspension() {
  const S = state.suspension;
  if (state.mission.estop) return;
  if (S.passage) { S.passage = null; return updateMissionButtonsUI(); }
  if (state.appMode !== "mission") setAppMode("mission");
  setSuspensionBench("off");
  state.mission.manualDrive = false; document.getElementById("kbd-hint").style.display = "none";
  state.mission.t = 0; applyMissionFrame(computeMissionStateAtT(0.2));     // bras replié, étape « rampe »
  analyserDynamique();
  S.passage = { liste: [["lent", VITESSE_LENTE, essai.lent], ["normal", state.mission.roverSpeedMs, essai.normal]], n: 0, t: 0 };
  avancerPassage(0); setCameraPreset("pivot"); updateMissionButtonsUI();
}
function avancerPassage(dt) {
  const P = state.suspension.passage, [nom, v, o] = P.liste[P.n], pose = state.mission.pose;
  P.t += dt * state.mission.speedMult;
  const e = o.images[Math.min(o.images.length - 1, Math.floor(P.t * 60))], dx = e.x - pose.x;
  tournerRoues(dx, 0, yawMission());
  Object.assign(pose, { x: e.x, z: 0, yaw: yawMission() });
  poserRover(e.x, 0, pose.yaw, e);
  document.getElementById("mis-speed").textContent = `${v.toFixed(2)} m/s`;
  document.getElementById("mis-slope").textContent = `${(Math.tan(e.tangage) * 100 * state.rover.dir).toFixed(1)} %`;
  if (state.ui.followCam && dt) {                        // la caméra avance avec le rover, revient avec lui au 2e passage
    const dy = e.y - P.y; camera.position.x += dx; camera.position.y += dy; controls.target.x += dx; controls.target.y += dy;
  }
  P.y = e.y;
  if (P.t * 60 < o.images.length) return;
  if (++P.n < P.liste.length) { P.t = 0; return; }
  state.suspension.passage = null; updateMissionButtonsUI();
  const l = [...essai.lignes, ...bilan.lignes.filter(o => o.groupe === "s")], pb = l.filter(o => o.etat === "err" || o.etat === "warn");
  consigner(`Test suspension : ${texteBilan(l).toLowerCase()}${pb.length ? " — " + pb.map(o => `${o.nom} : ${o.valeur}`).join(" ; ") : ""}`);
}
