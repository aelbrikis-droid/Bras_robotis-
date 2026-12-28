// Saisie de l'objet au clavier (touche F) : dans la mission pendant le pilotage clavier, et dans le dimensionnement.
// Le rover finit seul l'alignement devant l'objet, puis le bras joue les mêmes positions que la mission automatique.
const PORTEE_AIDE = 260;          // le rover se replace seul s'il est à moins de 260 mm de la bonne position
const geste = { suite: null, n: 0, t: 0, bras: 0, message: "", fin: 0 };

const texteSaisie = (t, duree = 3500) => { geste.message = t; geste.fin = performance.now() + duree; };
function annulerGeste() { geste.suite = null; geste.message = ""; }

/** Position du rover qui met l'objet (ou le bac) devant la pince : { x, z, yaw, ecart, libre }. */
function placeDevant(versBac) {
  const rv = state.rover, pose = state.mission.pose, bord = rv.dir === 1 ? ROVER_GEO.frontX : -ROVER_GEO.rearX;
  const a = bord + (versBac ? 155 : posesMission().objD), b = rv.zLat + PINCE_Z, X = versBac ? ARENA.depositX + 90 : ARENA.objX;
  const h = Math.round((pose.yaw - yawMission()) / (Math.PI / 2)) * Math.PI / 2, c = Math.cos(h), s = Math.sin(h);   // de face ou de côté
  const but = { x: X - (a * c + b * s), z: b - (b * c - a * s), yaw: h + yawMission() };
  const obs = obstaclesArene().filter(o => !checkRoverArenaCollision(pose.x, pose.z, pose.yaw, [o]).hit);
  but.ecart = Math.hypot(but.x - pose.x, but.z - pose.z);
  but.libre = true;
  for (let i = 1; i <= 20 && but.libre; i++) {
    const u = i / 20;
    but.libre = !checkRoverArenaCollision(lerp(pose.x, but.x, u), lerp(pose.z, but.z, u), lerp(pose.yaw, but.yaw, u), obs).hit;
  }
  return but;
}

/** Touche F pendant le pilotage clavier : prend l'objet, ou le dépose dans le bac s'il est déjà pris. */
function saisirAuClavier() {
  const M = state.mission;
  if (M.estop || !M.manualDrive || geste.suite) return;
  if (M.depositedObj) return texteSaisie("Objet déjà déposé : Reset pour recommencer.");
  const P = posesMission(), repli = getArmFoldedAngles(), ouverte = pinceOuverte(), fermee = pinceFermee(), porte = M.carryingObj;
  if (!porte && !P.saisie) return texteSaisie("Objet hors de portée du bras avec ces réglages.");
  const but = placeDevant(porte), repos = porte ? P.carry : repli;
  const lancer = suite => { geste.suite = suite; geste.n = geste.t = geste.bras = 0; geste.message = ""; pressedKeys.clear(); };
  if (but.ecart > PORTEE_AIDE || !but.libre) {
    // Bras resté déplié après un arrêt : il reprend d'abord sa position de transport
    if (["t1", "t4", "t3"].some(k => Math.abs(state[k] - repos[k]) > 0.02)) lancer([{ d: 1.2, bras: repos, pince: porte ? fermee : ouverte }]);
    return texteSaisie(but.ecart > PORTEE_AIDE ? (porte ? "Trop loin du bac : approchez le rover." : "Trop loin de l'objet : approchez le rover.") : "Pas assez de place pour s'aligner : reculez un peu.");
  }
  const place = { d: 0.4 + but.ecart / 250, rover: but };
  lancer(porte ? [
    { ...place, bras: P.carry, pince: fermee },
    { d: 1.0, bras: P.overBin }, { d: 0.9, bras: P.inBin },
    { d: 0.5, pince: ouverte, debut: () => { M.carryingObj = false; M.depositedObj = true; } },
    { d: 0.8, bras: P.overBin }, { d: 1.0, bras: repli, finir: () => { consigner("Objet déposé dans le bac au clavier"); texteSaisie("Objet déposé dans le bac."); } },
  ] : [
    { ...place, bras: repli, pince: ouverte },
    { d: 1.5, bras: P.pre }, { d: 1.3, bras: P.grasp },
    { d: 0.9, pince: fermee, finir: () => { M.carryingObj = true; } },
    { d: 1.4, bras: P.carry, finir: () => { consigner("Objet saisi au clavier"); texteSaisie("Objet saisi : allez au bac."); } },
  ]);
}

/** Avance le geste en cours. Renvoie true tant que le rover ne doit pas être conduit. */
function avancerGeste(dt) {
  if (!geste.suite) return false;
  const M = state.mission, e = geste.suite[geste.n], pose = M.pose;
  dt *= M.speedMult;
  if (!geste.t) {
    if (e.debut) e.debut();
    e.de = { t1: state.t1, t4: state.t4, t3: state.t3, pince: state.gripperHalfGap, ...pose };
  }
  geste.t += dt; if (!e.rover) geste.bras += dt;
  const s = smoothstep(geste.t / e.d);
  if (e.rover) {
    const x = lerp(e.de.x, e.rover.x, s), z = lerp(e.de.z, e.rover.z, s), yaw = lerp(e.de.yaw, e.rover.yaw, s);
    tournerRoues(x - pose.x, z - pose.z, yaw, yaw - pose.yaw); Object.assign(pose, { x, z, yaw });
  }
  if (e.bras) for (const k of ["t1", "t4", "t3"]) state[k] = lerp(e.de[k], e.bras[k], s);
  if (e.pince !== undefined) setGripperJawHalfGap(lerp(e.de.pince, e.pince, s));
  if (geste.t >= e.d) {
    geste.t = 0; geste.n++;
    if (geste.n >= geste.suite.length) geste.suite = null;
    if (e.finir) e.finir();
  }
  wristEffector.userData.carriedCylinder.visible = M.carryingObj;
  missionTargetCylinder.visible = !M.carryingObj && !M.depositedObj;
  missionDepositCylinder.visible = M.depositedObj;
  updateArmPose3D();
  const mt = document.getElementById("mis-timer");
  if (!M.depositedObj) { mt.textContent = `${geste.bras.toFixed(1)}s/8s`; mt.className = geste.bras <= 8 ? "c-ok" : "c-err"; }
  return true;
}

/** Bouton et ligne d'aide : disent si la touche F peut agir maintenant. */
function majSaisie() {
  const M = state.mission, b = document.getElementById("btn-saisir"), l = document.getElementById("saisie-etat");
  if (!M.manualDrive) { if (geste.suite || geste.message) annulerGeste(); b.hidden = true; return; }
  b.hidden = false;
  const but = geste.suite || M.depositedObj ? null : placeDevant(M.carryingObj), pret = !!but && but.libre && but.ecart <= PORTEE_AIDE;
  const poser = (e, t) => { if (e.dataset.t !== t) { e.dataset.t = t; e.textContent = t; } };
  poser(b, M.carryingObj ? "Déposer dans le bac (F)" : "Saisir l'objet (F)");
  b.disabled = !!geste.suite || M.depositedObj;
  b.classList.toggle("btn-ghost", !pret);
  const etape = M.carryingObj || M.depositedObj ? 5 : geste.suite ? 4 : 0;   // étape affichée dans le bandeau
  if (etape) for (const o of document.querySelectorAll(".step-btn")) {
    o.classList.toggle("active", +o.dataset.step === etape);
    o.classList.toggle("done", +o.dataset.step < etape || M.depositedObj);
  }
  if (geste.message && performance.now() > geste.fin) geste.message = "";
  poser(l, geste.message || (geste.suite ? "Mouvement en cours" : M.depositedObj ? "Objet déposé dans le bac."
    : pret ? (M.carryingObj ? "Bac à portée : appuyez sur F" : "Objet à portée : appuyez sur F") : M.carryingObj ? "Déposer : approchez du bac" : "Saisir : approchez de l'objet"));
}

window.addEventListener("keydown", e => {
  const c = document.activeElement;
  if (e.key.toLowerCase() !== "f" || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (c.tagName === "TEXTAREA" || c.tagName === "SELECT" || (c.tagName === "INPUT" && c.type === "text")) return;
  if (document.querySelector(".modal-bg.open")) return;
  if (state.appMode === "mission" && state.mission.manualDrive) { e.preventDefault(); saisirAuClavier(); }
  else if (state.appMode === "prediction" && !state.mission.estop) { e.preventDefault(); simulateGraspObject(); }
});
