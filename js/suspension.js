"use strict";
/* Suspension : l'essieu avant pivote de ±15° autour de l'axe longitudinal, l'essieu arrière est fixé au châssis.
   Calcul statique : appui des 4 roues sur le terrain, charge par roue, puis bilan de tous les points à vérifier.
   Ordre des roues partout : AV-G, AV-D, AR-G, AR-D (gauche et droite vues du rover, avant = +X). */
const ROUES = ["AV-G", "AV-D", "AR-G", "AR-D"];
const VOIE = 387.6, ALPHA_MAX = 15 * Math.PI / 180;   // écart entre roues gauche et droite (mm), butée du pivot
const NOMS_ETAPES = ["", "départ", "rampe", "passage étroit", "saisie", "dépôt"];
const yawMission = () => state.rover.dir === 1 ? 0 : Math.PI;   // le côté du bras passe toujours devant

/** Déplacement du sol (dx, dz) ramené dans le repère du rover. */
const versRover = (dx, dz, yaw) => [dx * Math.cos(yaw) - dz * Math.sin(yaw), dx * Math.sin(yaw) + dz * Math.cos(yaw)];
function tournerRoues(dx, dz, yaw) {
  const [a, b] = versRover(dx, dz, yaw), R = ROVER_GEO.wheelRadius, w = state.mission.wheelAngles;
  w.fl -= (a - b) / R; w.fr -= (a + b) / R; w.rl -= (a + b) / R; w.rr -= (a - b) / R;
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

// ------------------------------------------------------------ bilan
const bilan = { cle: "", courbe: [], lignes: [], etat: "ok" };
function analyserMission() {
  const S = state.suspension, bloque = S.pivotBloque, N = 500, courbe = [];
  const pire = { vide: { v: 0 }, alpha: { v: 0 }, charge: { v: 1e9 }, garde: { v: 1e9 }, marge: { v: 1e9 }, mur: { v: 1e9 } };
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
  ajouter("m", niveau(pire.mur.v, 1, 30), "Distance mini aux murs et bords", mm(pire.mur.v));
  ajouter("m", niveau(pire.marge.v, 0, 40), "Marge avant basculement", `${mm(pire.marge.v)} (${pire.marge.ou})`);
  bilan.courbe = courbe; bilan.lignes = l;
  bilan.etat = etatDe(l);
}
const etatDe = l => l.some(o => o.etat === "err") ? "err" : l.some(o => o.etat === "warn") ? "warn" : "ok";
const texteBilan = l => { const n = k => l.filter(o => o.etat === k).length; return n("err") ? `${n("err")} DÉFAUT${n("err") > 1 ? "S" : ""}` : n("warn") ? `${n("warn")} À SURVEILLER` : "AUCUN DÉFAUT"; };

function afficherBilan() {
  for (const [g, id] of [["s", "bilan-susp"], ["m", "bilan-mission"]]) {
    const l = bilan.lignes.filter(o => o.groupe === g), b = document.getElementById(id + "-badge"), e = etatDe(l);
    b.className = "badge badge-" + e; b.textContent = texteBilan(l);
    document.getElementById(id).innerHTML = l.map(o => `<li class="${o.etat}"><i aria-hidden="true">${{ ok: "✓", warn: "!", err: "✕", info: "i" }[o.etat]}</i><div><span>${o.nom}</span><b>${o.valeur}</b>${o.conseil ? `<small>${o.conseil}</small>` : ""}</div></li>`).join("");
  }
  tracerPivot();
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
  const vue = `${state.mission.t}|${document.documentElement.dataset.theme}|${document.getElementById("graphe-pivot").clientWidth}`;
  if (vue !== bilan.vue) { bilan.vue = vue; tracerPivot(); }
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
/** Fait passer le rover sur la rampe et sa bosse, caméra sur le pivot, puis donne le résultat. */
function testerSuspension() {
  if (state.mission.estop) return;
  if (state.appMode !== "mission") setAppMode("mission");
  setSuspensionBench("off");
  state.mission.manualDrive = false; document.getElementById("kbd-hint").style.display = "none";
  state.mission.t = 0.17; applyMissionFrame(computeMissionStateAtT(0.17));
  setCameraPreset("pivot");
  state.mission.tFin = 0.33; state.mission.playing = true; updateMissionButtonsUI();
}
function finEssaiSuspension() {
  const l = bilan.lignes.filter(o => o.groupe === "s"), pb = l.filter(o => o.etat === "err" || o.etat === "warn");
  consigner(`Test suspension : ${texteBilan(l).toLowerCase()}${pb.length ? " — " + pb.map(o => `${o.nom} : ${o.valeur}`).join(" ; ") : ""}`);
}
