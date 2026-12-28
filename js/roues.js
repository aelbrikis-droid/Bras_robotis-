// Roues mecanum : loi de rotation, flèches 3D au-dessus des roues et petit schéma pendant le pilotage clavier.
// Repère du châssis : x vers l'avant, z vers la droite, lacet positif vers la gauche. Galets montés en X (relevé dans la CAO).
// Au sol, l'axe du galet suit la direction (1, s) : la roue i doit fournir  R·ω = vx + s·vz  à l'endroit où elle touche le sol.
const GALETS = { fl: 1, fr: -1, rl: -1, rr: 1 };
const sensRoues = { avant: null, w: { fl: 0, fr: 0, rl: 0, rr: 0 }, fleches: null, texte: "" };   // w en rad/s, positif = roule vers l'avant du châssis

/** Fait tourner les 4 roues pour un déplacement du sol (dx, dz) et une rotation dyaw du rover. */
function tournerRoues(dx, dz, yaw, dyaw = 0) {
  const [a, b] = versRover(dx, dz, yaw), R = ROVER_GEO.wheelRadius;
  for (const k in GALETS) {
    const x = k[0] === "f" ? ROVER_GEO.axleFrontX : ROVER_GEO.axleRearX, z = k[1] === "l" ? -ROVER_GEO.trackHalfZ : ROVER_GEO.trackHalfZ;
    state.mission.wheelAngles[k] -= ((a + dyaw * z) + GALETS[k] * (b - dyaw * x)) / R;
  }
}

function creerFleches() {
  const art = getOrBuildArticulatedRover(), f = {}, r = 94, demi = rad(48);
  for (const k in GALETS) {
    const wp = art.wheelPivots[k.toUpperCase()], g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0x2563eb });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(r, 5, 10, 32, 2 * demi), mat); arc.rotation.z = Math.PI / 2 - demi;
    const pointe = new THREE.Mesh(new THREE.ConeGeometry(15, 32, 18), mat);
    pointe.position.set(r * Math.sin(demi + 0.12), r * Math.cos(demi + 0.12), 0); pointe.rotation.z = -Math.PI / 2 - demi - 0.12;
    g.add(arc, pointe); g.position.set(wp.cx, wp.cy, wp.cz); g.visible = false; wp.parent.add(g);
    f[k] = { g, mat };
  }
  return f;
}

/** Nom du mouvement à partir des 4 vitesses, vu du conducteur (côté bras devant). */
function nomMouvement({ fl, fr, rl, rr }, dir) {
  const m = [[(fl + fr + rl + rr) * dir, "Avance", "Recule"], [(fl - fr - rl + rr) * dir, "Latéral à droite", "Latéral à gauche"], [fr + rr - fl - rl, "Pivot à gauche", "Pivot à droite"]]
    .sort((p, q) => Math.abs(q[0]) - Math.abs(p[0]));
  if (Math.abs(m[0][0]) < 0.4) return "À l'arrêt";
  return Math.abs(m[1][0]) > 0.2 * Math.abs(m[0][0]) ? "Mouvement combiné" : m[0][m[0][0] > 0 ? 1 : 2];
}

function rouesTic(dt) {
  const M = state.mission, S = sensRoues, actif = state.appMode === "mission" && (M.playing || M.manualDrive) && !M.estop;
  for (const k in GALETS) {
    let v = actif && S.avant && dt > 0 ? (S.avant[k] - M.wheelAngles[k]) / dt : 0;
    if (Math.abs(v) > 60) v = 0;                                  // le rover a été replacé d'un coup, il n'a pas roulé
    S.w[k] = actif ? S.w[k] + (v - S.w[k]) * Math.min(1, dt * 14) : 0;
  }
  S.avant = { ...M.wheelAngles };
  if (!S.fleches) { if (!actif) return; S.fleches = creerFleches(); }
  const dir = state.rover.dir;
  for (const k in GALETS) {
    const { g, mat } = S.fleches[k], w = S.w[k];
    g.visible = Math.abs(w) > 0.15;
    g.rotation.y = w < 0 ? Math.PI : 0;
    mat.color.setHex(w * dir > 0 ? 0x2563eb : 0xea580c);          // bleu : la roue avance, orange : elle recule
  }
  if (M.manualDrive) dessinerSchemaRoues(dir);
}

/** Schéma vu de dessus, côté bras en haut : sens et vitesse de chaque roue. */
function dessinerSchemaRoues(dir) {
  const S = sensRoues, haut = dir === 1 ? ["fl", "fr", "rl", "rr"] : ["rr", "rl", "fr", "fl"];
  const n = haut.map(k => Math.round(S.w[k] * dir * 60 / (2 * Math.PI))), nom = nomMouvement(S.w, dir), cle = n + nom;
  if (cle === S.texte) return;
  S.texte = cle;
  document.getElementById("roues-nom").textContent = nom;
  haut.forEach((k, i) => {
    const g = document.getElementById("roue-" + i), v = n[i];
    g.setAttribute("class", v > 1 ? "avance" : v < -1 ? "recule" : "arret");
    g.querySelector("path.sens").setAttribute("d", v > 1 ? "M0 13V-10M-6-4L0-12L6-4" : v < -1 ? "M0-13V10M-6 4L0 12L6 4" : "M-5 0H5");
    g.querySelector("text").textContent = Math.abs(v) > 1 ? Math.abs(v) : "0";
  });
}
