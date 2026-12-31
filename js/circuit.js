"use strict";
/* Circuit électrique du bras prototype : Arduino Mega 2560, deux drivers TB6560 empilés sur entretoises, fils.
   Cartes modélisées aux cotes réelles (mm) : Mega 101,6 × 53,3 ; TB6560 75 × 50. Les broches sont celles du programme Arduino.
   Ce module est affiché seulement dans le contrôle du bras. */
const CABLAGE = [
  // couleur, départ, arrivée
  ["#7b3f12", "D4", "TB6560 θ₁ · CLK+", "marron, pas"],
  ["#ff7a00", "D3", "TB6560 θ₁ · CW+", "orange, sens"],
  ["#ffd60a", "D2", "TB6560 θ₁ · EN+", "jaune, activation"],
  ["#7b3f12", "D7", "TB6560 θ₄ · CLK+", "marron, pas"],
  ["#ff7a00", "D6", "TB6560 θ₄ · CW+", "orange, sens"],
  ["#ffd60a", "D5", "TB6560 θ₄ · EN+", "jaune, activation"],
  ["#111827", "GND", "CLK−, CW−, EN− des deux TB6560", "noirs, tous reliés"],
  ["#7c3aed", "D52", "Capteur FC1", "autre fil à GND"],
  ["#db2777", "D53", "Capteur FC2", "autre fil à GND"],
  ["#dc2626", "Alimentation 12 à 24 V", "+ et GND des deux TB6560", "pas par l'Arduino"],
];
const FILS_MOTEUR = [["#2563eb", "bleu"], ["#dc2626", "rouge"], ["#16a34a", "vert"], ["#111827", "noir"]];   // sur A+, A−, B+, B−
// Position des broches sur la carte (mm) : rangée numérique, puis connecteur double du bout (52, 53 et leurs GND)
const BROCHE = { D2: [57.15, 50.8], D3: [54.61, 50.8], D4: [52.07, 50.8], D5: [49.53, 50.8], D6: [46.99, 50.8], D7: [44.45, 50.8], GND: [26.42, 50.8],
  D52: [93.98, 10.16], D53: [96.52, 10.16], GND52: [93.98, 7.62], GND53: [96.52, 7.62] };
const MEGA = { x: -129.5, y: 13, z: 96 }, TB = { x: -127, z: -98, y: [27, 63] };   // position sur la plaque ; TB.y : étage du bas (θ₁) et du haut (θ₄)
const circuit = { groupe: null, voyants: null };

/** Dessin d'une carte sur un canvas, 8 pixels par mm. */
function dessinCarte(l, h, fond, dessiner) {
  const c = document.createElement("canvas"), e = 8; c.width = l * e; c.height = h * e;
  const g = c.getContext("2d"); g.scale(e, e); g.fillStyle = fond; g.fillRect(0, 0, l, h);
  dessiner(g, (t, x, y, taille, place = "center", angle = 0) => { g.save(); g.translate(x, y); g.rotate(angle); g.font = `600 ${taille}px Roboto, sans-serif`; g.textAlign = place; g.textBaseline = "middle"; g.fillText(t, 0, 0); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
/** Hasard reproductible pour les pistes et les petits composants. */
function tirage(graine) { let s = graine; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function circuit3D(h0) {
  if (circuit.groupe && circuit.h0 === h0 && circuit.x2 === state.fc2Roller.x) return circuit.groupe;
  if (circuit.groupe) circuit.groupe.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
  const G = circuit.groupe = new THREE.Group(); circuit.h0 = h0; circuit.x2 = state.fc2Roller.x;   // les fils suivent la hauteur des cales et la place de FC2
  const mat = (color, roughness = 0.55, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const M = { noir: mat(0x15171b), gris: mat(0x4b5563), metal: mat(0xc9ced6, 0.3, 0.8), laiton: mat(0xc9a14a, 0.35, 0.75), blanc: mat(0xf1f3f5), rouge: mat(0xc81e1e, 0.45), vert: mat(0x2e9e4f, 0.5),
    alu: mat(0xaab2bd, 0.4, 0.7), bleuCondo: mat(0x1f2937, 0.35, 0.3), orange: mat(0xd97706) };
  M.voyant = new THREE.MeshStandardMaterial({ color: 0x274d33, emissive: 0x000000 }); circuit.voyants = M.voyant;
  const boite = (g, l, h, p, x, y, z, m, bord = false) => { const o = addMeshWithEdges(g, new THREE.BoxGeometry(l, h, p), m, bord ? MAT.metalEdge : null); o.position.set(x, y + h / 2, z); return o; };
  const tube = (g, r, h, x, y, z, m, n = 20) => { const o = addMeshWithEdges(g, new THREE.CylinderGeometry(r, r, h, n), m, null); o.position.set(x, y + h / 2, z); return o; };
  const plaque = (g, contour, trous, ep, dessus, chant) => {   // x vers la droite, y du contour -> z vers l'arrière
    const f = new THREE.Shape(); contour.forEach(([x, y], i) => i ? f.lineTo(x, y) : f.moveTo(x, y)); f.closePath();
    for (const [x, y] of trous) { const t = new THREE.Path(); t.absarc(x, y, 1.6, 0, 2 * Math.PI, true); f.holes.push(t); }
    const xs = contour.map(o => o[0]), ys = contour.map(o => o[1]), L = Math.max(...xs), H = Math.max(...ys);
    const corps = new THREE.Mesh(new THREE.ExtrudeGeometry(f, { depth: ep, bevelEnabled: false, curveSegments: 10 }), chant);
    corps.rotation.x = -Math.PI / 2; corps.castShadow = corps.receiveShadow = true; g.add(corps);
    const geo = new THREE.ShapeGeometry(f, 10), P = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / L, P.getY(i) / H);
    const face = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: dessus, roughness: 0.5, metalness: 0.08 }));
    face.rotation.x = -Math.PI / 2; face.position.y = ep + 0.05; face.receiveShadow = true; g.add(face);
  };
  const trousMega = [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56], [90.17, 50.8], [96.52, 2.54]];

  // ---------------------------------------------------------- Arduino Mega 2560
  const mega = new THREE.Group(); mega.position.set(MEGA.x, MEGA.y, MEGA.z); G.add(mega);
  const rangees = [[18.8, 10, 50.8], [44.45, 8, 50.8], [67.31, 8, 50.8], [27.94, 8, 2.54], [50.8, 8, 2.54], [73.66, 8, 2.54]];
  plaque(mega, [[0, 0], [96.52, 0], [99.06, 2.54], [99.06, 37.6], [101.6, 40.1], [101.6, 51.3], [99.06, 53.34], [0, 53.34]], trousMega, 1.6,
    dessinCarte(101.6, 53.34, "#0b5c86", (g, ecrire) => {
      const r = tirage(7); g.strokeStyle = "rgba(120,190,225,.28)"; g.lineWidth = 0.25;
      for (let i = 0; i < 150; i++) { let x = 8 + r() * 86, y = 7 + r() * 40; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { r() < 0.5 ? x += (r() - 0.5) * 18 : y += (r() - 0.5) * 12; g.lineTo(x, y); } g.stroke(); }
      g.fillStyle = "#ffffff"; ecrire("ARDUINO", 78, 21, 5.2); ecrire("MEGA 2560", 78, 26.6, 4);
      const y = 53.34;
      ["SCL", "SDA", "AREF", "GND", "13", "12", "11", "10", "9", "8"].forEach((t, i) => ecrire(t, 18.8 + 2.54 * i, y - 45.8, 1.45, "center", -Math.PI / 2));
      for (let i = 0; i < 8; i++) { ecrire(String(7 - i), 44.45 + 2.54 * i, y - 46.6, 1.6); ecrire(String(14 + i), 67.31 + 2.54 * i, y - 46.6, 1.6); ecrire("A" + i, 50.8 + 2.54 * i, y - 6.6, 1.5); ecrire("A" + (8 + i), 73.66 + 2.54 * i, y - 6.6, 1.5); }
      ["", "IOREF", "RST", "3V3", "5V", "GND", "GND", "VIN"].forEach((t, i) => ecrire(t, 27.94 + 2.54 * i, y - 7.4, 1.4, "center", -Math.PI / 2));
      ecrire("DIGITAL (PWM ~)", 45, 10.6, 1.9); ecrire("COMMUNICATION", 77, 10.6, 1.9); ecrire("ANALOG IN", 72, 43.6, 1.9); ecrire("POWER", 37, 42.4, 1.9);
    }), mat(0x0a4a6d));
  const contacts = [];
  for (const [x, n, y] of rangees) { boite(mega, 2.54 * n, 8.5, 2.5, x + 1.27 * (n - 1), 1.6, -y, M.noir); for (let i = 0; i < n; i++) contacts.push([x + 2.54 * i, -y]); }
  boite(mega, 5.08, 8.5, 45.72, 95.25, 1.6, -29.21, M.noir); for (let i = 0; i < 18; i++) contacts.push([93.98, -7.62 - 2.54 * i], [96.52, -7.62 - 2.54 * i]);
  const trous = new THREE.InstancedMesh(new THREE.BoxGeometry(1.1, 0.2, 1.1), M.laiton, contacts.length), pose = new THREE.Matrix4();
  contacts.forEach(([x, z], i) => trous.setMatrixAt(i, pose.makeTranslation(x, 10.12, z))); mega.add(trous);
  boite(mega, 16, 10.8, 12, 1.7, 1.6, -38.1, M.metal, true); boite(mega, 0.4, 7, 8, -6.4, 3.4, -38.1, M.blanc);                       // USB-B
  boite(mega, 13.3, 10.9, 8.9, 4.8, 1.6, -7.8, M.noir, true); const jack = tube(mega, 3.1, 0.6, -2.1, 0, -7.8, M.gris); jack.rotation.z = Math.PI / 2; jack.position.y = 7.8;   // alimentation
  boite(mega, 14, 1.2, 14, 55.5, 1.8, -26.5, M.noir); tube(mega, 0.7, 0.1, 50.6, 3, -31.4, M.gris);                                    // ATmega2560
  const pattes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.3, 1), M.metal, 100);
  for (let i = 0; i < 100; i++) { const c = i >> 2, a = (i % 4) * Math.PI / 2, d = -6 + c * 0.5; pose.makeRotationY(a); pose.setPosition(55.5 + d * Math.cos(a) + 7.5 * Math.sin(a), 1.85, -26.5 - d * Math.sin(a) + 7.5 * Math.cos(a)); pattes.setMatrixAt(i, pose); }
  mega.add(pattes);
  boite(mega, 5, 1, 5, 21, 1.7, -36.5, M.noir); boite(mega, 11.4, 3.6, 4.6, 25, 1.6, -29, M.metal); boite(mega, 6.5, 1.8, 6.5, 22, 1.6, -9.5, M.noir);   // ATmega16U2, quartz, régulateur
  tube(mega, 3.2, 5.6, 13, 1.6, -15.5, M.metal); tube(mega, 3.2, 5.6, 13, 1.6, -23, M.metal);
  boite(mega, 5, 8.5, 7.6, 65.6, 1.6, -27.9, M.noir); for (let i = 0; i < 6; i++) boite(mega, 0.65, 3, 0.65, 64.3 + 2.54 * (i % 2), 8, -25.4 - 2.54 * (i / 2 | 0), M.laiton);
  boite(mega, 6, 2.4, 6, 74, 1.6, -36.5, M.metal); tube(mega, 1.7, 1.4, 74, 4, -36.5, M.rouge);                                        // bouton reset
  boite(mega, 1.6, 0.9, 0.9, 67, 1.6, -41.5, M.voyant); boite(mega, 1.6, 0.9, 0.9, 36, 1.6, -41, M.orange);
  for (const [x, y] of trousMega) { tube(mega, 2.6, 8, x, -8, -y, M.laiton, 6); tube(mega, 2.7, 1.6, x, 1.6, -y, M.metal, 14); }

  // ---------------------------------------------------------- drivers TB6560 empilés
  const carteTB = dessinCarte(75, 50, "#0f7a55", (g, ecrire) => {
    const r = tirage(23); g.strokeStyle = "rgba(150,225,190,.25)"; g.lineWidth = 0.5;
    for (let i = 0; i < 60; i++) { let x = 8 + r() * 58, y = 4 + r() * 42; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { r() < 0.5 ? x += (r() - 0.5) * 16 : y += (r() - 0.5) * 12; g.lineTo(x, y); } g.stroke(); }
    g.strokeStyle = g.fillStyle = "#f4f7f5"; g.lineWidth = 0.2;
    for (let i = 0; i <= 9; i++) { g.beginPath(); g.moveTo(26, 16 + 2.4 * i); g.lineTo(46, 16 + 2.4 * i); g.stroke(); }
    for (let i = 0; i <= 5; i++) { g.beginPath(); g.moveTo(26 + 4 * i, 16); g.lineTo(26 + 4 * i, 37.6); g.stroke(); }
    for (let i = 0; i < 45; i++) ecrire(r() < 0.5 ? "ON" : "OFF", 28 + 4 * (i % 5), 17.3 + 2.4 * (i / 5 | 0), 1.25);
    ecrire("TB6560 3A", 37, 13.6, 2.6);
    ["CLK+", "CLK−", "CW+", "CW−", "EN+", "EN−"].forEach((t, i) => ecrire(t, 11, 12.3 + 5.08 * i, 1.7, "left"));
    ["+", "GND", "A+", "A−", "B+", "B−"].forEach((t, i) => ecrire(t, 64, 12.3 + 5.08 * i, 1.7, "right"));
  });
  const borne = (g, x, cote) => {   // bornier vert à 6 vis
    boite(g, 8, 10, 30.5, x, 1.6, 25, M.vert, true);
    for (let i = 0; i < 6; i++) { tube(g, 1.7, 0.3, x, 11.5, 12.3 + 5.08 * i, M.metal, 12); boite(g, 0.3, 3.6, 3.2, x + cote * 4, 3.4, 12.3 + 5.08 * i, M.noir); }
  };
  TB.y.forEach((y, etage) => {
    const g = new THREE.Group(); g.position.set(TB.x, y, TB.z); G.add(g);
    const pcb = new THREE.Group(); pcb.position.z = 50; g.add(pcb);
    const coins = [[3, 3.5], [72, 3.5], [3, 46.5], [72, 46.5]];
    plaque(pcb, [[0, 0], [75, 0], [75, 50], [0, 50]], coins, 1.6, carteTB, mat(0x0b5f42));
    borne(g, 5, -1); borne(g, 70, 1);                                                   // signaux côté Arduino, puissance côté moteurs
    const c1 = tube(g, 5, 13, 58, 1.6, 45, M.bleuCondo); tube(g, 4.8, 0.2, 58, 14.6, 45, M.alu); tube(g, 3.2, 8, 36, 1.6, 46, M.bleuCondo); tube(g, 3, 0.2, 36, 9.6, 46, M.alu); c1.castShadow = true;
    for (let i = 0; i < 6; i++) { boite(g, 6.4, 0.7, 2.4, 53, 1.7, 17 + 3.3 * i, M.noir); boite(g, 7.2, 0.5, 2, 53, 1.65, 17 + 3.3 * i, M.metal); }   // résistances de mesure
    for (let i = 0; i < 3; i++) boite(g, 5, 3, 6, 19.5, 1.6, 17 + 8 * i, M.noir);                                            // optocoupleurs
    boite(g, 10, 1.6, 4, 24, 1.6, 44, M.noir); boite(g, 6, 2.2, 6, 45, 1.6, 45, M.noir);
    for (let i = 0; i < 3; i++) { boite(g, 4, 3.4, 8.4, 32 + 6 * i, 1.6, 7.5, M.metal); boite(g, 1.6, 2, 2, 32 + 6 * i, 5, 6, M.noir); }   // interrupteurs à glissière
    boite(g, 17, 5, 9.6, 19, 1.6, 7.5, M.rouge); for (let i = 0; i < 6; i++) boite(g, 1.3, 0.8, 2.2, 12.8 + 2.5 * i, 6.6, i % 2 ? 6 : 9, M.blanc);   // DIP
    boite(g, 1.6, 0.9, 0.9, 12, 1.6, 42, M.voyant);
    boite(g, 44, 3, 34, 36, -8, 27, M.alu); for (let i = 0; i < 9; i++) boite(g, 1.2, 9, 34, 15.6 + 5.1 * i, -17, 27, M.alu); boite(g, 22, 5, 12, 36, -5, 27, M.noir);   // TB6560AHQ et radiateur, sous la carte
    const bas = etage ? y - TB.y[0] - 1.6 : y - 5;
    for (const [x, z] of coins) { tube(g, 2.9, bas, x, -bas, z, M.laiton, 6); if (etage) tube(g, 2.8, 2, x, 1.6, z, M.metal, 6); }                                           // entretoises
  });

  // ---------------------------------------------------------- fils
  const fil = (points, couleur, r = 0.85) => {
    const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, "centripetal"), 12 * points.length, r, 7), mat(new THREE.Color(couleur).convertSRGBToLinear(), 0.6, 0.02));
    o.castShadow = true; G.add(o);
  };
  const broche = (nom, d = 0) => [MEGA.x + BROCHE[nom][0] + d, MEGA.y + 9, MEGA.z - BROCHE[nom][1]];
  const signal = (e, i) => [TB.x - 0.5, TB.y[e] + 5, TB.z + 12.3 + 5.08 * i], puissance = (e, i) => [TB.x + 75.5, TB.y[e] + 5, TB.z + 12.3 + 5.08 * i];
  const teinte = nom => CABLAGE.find(l => l[1] === nom)[0];
  const versDriver = (nom, e, i, k, d = 0) => {
    const [x, y, z] = broche(nom, d), f = signal(e, i);
    fil([[x, y - 4, z], [x, y + 9 + k, z - 2], [x - 14, y + 17 + k, z - 11], [-124 - k * 0.7, 40 + k, 12 + k], [-138 - k, f[1] + 4 + k * 0.6, -18], [f[0] - 11 - k * 0.6, f[1] + 1, f[2] + 6], f], teinte(nom));
  };
  ["D4", "D3", "D2"].forEach((n, i) => versDriver(n, 0, 2 * i, 1.6 * i)); ["D7", "D6", "D5"].forEach((n, i) => versDriver(n, 1, 2 * i, 4.8 + 1.6 * i));
  // Les bornes « − » des deux drivers sont toutes reliées, avec un seul départ vers GND
  versDriver("GND", 0, 1, 2.4);
  const pont = (a, b, k) => fil([a, [a[0] - k, a[1] - 3, a[2] + 2], [b[0] - k, b[1] - 3, b[2] - 2], b], "#111827");
  for (const e of [0, 1]) for (const i of [1, 3]) pont(signal(e, i), signal(e, i + 2), 5);
  { const a = signal(0, 5), b = signal(1, 5); fil([a, [a[0] - 9, a[1] + 2, a[2] + 3], [b[0] - 9, b[1] - 4, b[2] + 3], b], "#111827"); }
  // Capteurs : fil de signal en haut, fil noir en bas ; ceux de FC1 passent au-dessus de FC2
  const f1 = state.fc1Roller, f2 = state.fc2Roller, b1 = [f1.x - 44, f1.z - 0.4], b2 = [f2.x - 44.6, f2.z + 0.5];
  for (const [nom, [xc, zc], d, passage] of [["D52", b1, 0, k => [[-93 - k, 37 - k, 22], [-91 - k, 32 - k, -9]]], ["D53", b2, 3, k => [[-112 - k, 38 - k, 40]]]]) {
    const [x, y, zb] = broche(nom), m = broche("GND" + nom.slice(1));
    fil([[x, y - 4, zb], [x, y + 9 + d, zb - 2], [x - 14, y + 13 + d, 62 + d], ...passage(0), [xc - 9, 22, zc + 4], [xc - 7, 18, zc + 1], [xc, 18.5, zc]], teinte(nom));
    fil([[m[0], m[1] - 4, m[2]], [m[0], m[1] + 7 + d, m[2] - 2], [m[0] - 15, m[1] + 10 + d, 60 + d], ...passage(3), [xc - 11, 12, zc + 4], [xc - 9, 9, zc + 1], [xc, 8.5, zc]], "#111827");
  }
  const phases = FILS_MOTEUR.map(f => f[0]), haut = h0 + 27;   // les fils sortent en haut des moteurs, comme dans la CAO
  phases.forEach((k, i) => {
    const d = (i - 1.5) * 1.8, a = puissance(0, 2 + i), b = puissance(1, 2 + i);
    fil([[d, haut - 2, -77], [d - 5, haut + 9, -80], [-24, haut + 2, -84 + d], [-37, 50, -80 + d], [a[0] + 9, a[1] + 3, a[2]], a], k);
    fil([[d, haut - 2, 77], [d - 5, haut + 10, 78], [-26, haut + 2, 72 + d], [-36 + d, 42, 48], [-32 + d, 12, 20], [-32 + d, 10, -25], [-37 + d * 0.5, 34, -52 + d], [b[0] + 9, b[1] + 1, b[2]], b], k);
  });
  [["#dc2626", 0], ["#111827", 1]].forEach(([k, i]) => {
    const a = puissance(0, i), b = puissance(1, i), z = -106 - 3.4 * i;
    fil([b, [b[0] + 8, b[1] - 5, b[2] - 2], [a[0] + 9 + i * 2, 45, a[2] - 5], [a[0] + 5, a[1] + 1, a[2]], a], k, 1.2);
    fil([a, [a[0] + 7, a[1] - 5, a[2] - 3], [-46 + 2 * i, 12, z + 4], [-62, 7.5, z - 3], [-100, 3 + i, -128 - 4 * i], [-150, 2.5, -138 - 4 * i]], k, 1.5);
  });
  boite(G, 16, 11.5, 11.5, MEGA.x - 14.5, MEGA.y + 1.2, MEGA.z - 38.1, M.noir, true);                                                   // câble USB vers l'ordinateur
  fil([[MEGA.x - 22, MEGA.y + 7, MEGA.z - 38.1], [-170, 17, 60], [-196, 4, 78], [-215, 2.6, 130], [-205, 2.6, 185]], "#1f2937", 2.3);
  majVoyants();
  return G;
}
/** Les voyants verts s'allument quand la vraie carte est connectée. */
function majVoyants() { if (circuit.voyants) circuit.voyants.emissive.setHex(brasReel() ? 0x22ff66 : 0); }
/** Noms des cartes : seulement de près, sinon ils se chevauchent. */
const etiquettesCircuit = () => camera.position.distanceTo(armMountGroup.localToWorld(new THREE.Vector3(-72, 30, 0))) > 620 ? [] : [
  [new THREE.Vector3(MEGA.x + 60, 34, 74), "Arduino Mega"], [new THREE.Vector3(TB.x + 30, TB.y[1] + 25, -75), "TB6560 θ₄"], [new THREE.Vector3(TB.x + 30, TB.y[0] + 2, -48), "TB6560 θ₁"],
  [new THREE.Vector3(state.fc1Roller.x - 20, 42, state.fc1Roller.z), "FC1"], [new THREE.Vector3(state.fc2Roller.x - 22, 42, state.fc2Roller.z), "FC2"],
];
function voirCircuit() {
  if (vue.mode !== "3d") choisirVue("3d");
  const o = armMountGroup.localToWorld(new THREE.Vector3(-72, 30, 0)), p = armMountGroup.localToWorld(new THREE.Vector3(-265, 235, 130));
  placerCamera(p.toArray(), o.toArray());
}
document.getElementById("table-cablage").innerHTML = `<table class="cmp-table cablage"><thead><tr><th>Arduino</th><th>Vers</th></tr></thead><tbody>${CABLAGE.map(([k, a, b, c]) => `<tr><td><i style="background:${k}"></i><span>${a}</span></td><td><span>${b}</span><br><small>${c}</small></td></tr>`).join("")}<tr><td>${FILS_MOTEUR.map(f => `<i style="background:${f[0]}"></i>`).join("")}<span>Moteurs</span></td><td><span>A+, A−, B+, B−</span><br><small>bleu, rouge, vert, noir</small></td></tr></tbody></table>`;
