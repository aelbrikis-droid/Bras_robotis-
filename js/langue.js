"use strict";
/* Version anglaise. L'interface est écrite en français ; si la langue choisie est l'anglais,
   chaque texte est remplacé à l'affichage grâce au dictionnaire ci-dessous (français ⇒ anglais).
   Les nombres sont ignorés pendant la recherche et remis dans le même ordre : une ligne sert pour toutes les valeurs.
   Un texte composé de plusieurs morceaux est traduit morceau par morceau.
   Pour ajouter un texte : une ligne « français ⇒ anglais ». */
const DICO_EN = `
E-GUARD — Simulateur ⇒ E-GUARD — Simulator
E-GUARD — Rover d'intervention ⇒ E-GUARD — Intervention rover
E-GUARD — Choix du module ⇒ E-GUARD — Choose a module
E-GUARD — Configuration ⇒ E-GUARD — Settings
E-GUARD — À propos ⇒ E-GUARD — About
E-GUARD — Aide ⇒ E-GUARD — Help
Retour ⇒ Back
Accueil ⇒ Home
Aide ⇒ Help
AIDE ⇒ HELP
Configuration ⇒ Settings
À propos ⇒ About
À PROPOS ⇒ ABOUT
Quitter ⇒ Quit
QUITTER ⇒ QUIT
COMMENCER ⇒ START
Mode Sombre ⇒ Dark Mode
Mode Clair ⇒ Light Mode
Changer de mode ⇒ Change mode
Rover d'intervention ⇒ Intervention rover
GROUPE 7 ⇒ GROUP 7
· Projet Rover d'intervention · EMINES — UM6P ⇒ · Intervention Rover Project · EMINES — UM6P
· Projet Rover d'intervention · EMINES — UM6P · 2026-2027 ⇒ · Intervention Rover Project · EMINES — UM6P · 2026-2027
À bientôt ! ⇒ See you soon!
Vous pouvez fermer cet onglet. ⇒ You can close this tab.
Revenir au simulateur ⇒ Back to the simulator
Revenir à l'accueil ⇒ Back to home
Revenir aux modules ⇒ Back to modules
Revenir à la page ⇒ Back to the page
Navigation ⇒ Navigation
Logo E-GUARD ⇒ E-GUARD logo
Étude de basculement ⇒ Tipping study
Masses, pente et stabilité ⇒ Masses, slope and stability
Dimensionnement du bras ⇒ Arm sizing
Longueurs et zone de saisie ⇒ Lengths and grasping area
Mission & suspension ⇒ Mission & suspension
Parcours, obstacles, clavier ⇒ Course, obstacles, keyboard
Contrôle du bras ⇒ Arm control
Point, trajet, caméra, Arduino ⇒ Point, path, camera, Arduino
Historique & rapports ⇒ History & reports
Comparer, recharger, exporter ⇒ Compare, reload, export
Retour au choix du module ⇒ Back to module selection
Module précédent ⇒ Previous module
Module suivant ⇒ Next module
Changer de module (touches 1 à 5) ⇒ Change module (keys 1 to 5)
Choisissez votre module de travail ⇒ Choose your work module
Sélectionnez le module adapté pour l'étude, le dimensionnement et les tests du rover d'intervention ⇒ Select the right module to study, size and test the intervention rover
Étude de ⇒ Tipping
Basculement ⇒ Study
Dimensionnement ⇒ Arm
du Bras ⇒ Sizing
Suspension ⇒ Suspension
Contrôle du Bras ⇒ Arm Control
Historique & ⇒ History &
Rapports ⇒ Reports
Calcul du centre de gravité, angles critiques de basculement et analyse de stabilité statique et dynamique du rover. ⇒ Centre of gravity, critical tipping angles, and static and dynamic stability analysis of the rover.
Calcul et optimisation des longueurs des segments du bras robotique articulé selon l'espace de travail et charges utiles. ⇒ Calculation and optimisation of the robotic arm segment lengths for the workspace and payloads.
Tests du rover en mission, évaluation des suspensions et validation des résultats d'étude et de dimensionnement. ⇒ Rover mission tests, suspension assessment and validation of the study and sizing results.
Interface de pilotage direct, contrôle cinématique, trajectoires et manipulation en temps réel du bras robotique. ⇒ Direct control interface, kinematic control, paths and real-time handling of the robotic arm.
Historique complet des dimensionnements, résultats d'études de basculement, rapports de mission et données archivées. ⇒ Full history of arm sizing, tipping study results, mission reports and archived data.
ÉVALUER LA STABILITÉ ⇒ CHECK STABILITY
DIMENSIONNER LE BRAS ⇒ SIZE THE ARM
TESTER LA MISSION ⇒ TEST THE MISSION
PILOTER LE BRAS ⇒ CONTROL THE ARM
HISTORIQUE DU PROJET ⇒ PROJECT HISTORY
Paramètres ⇒ Parameters
Résultats ⇒ Results
Masses (CDC ≤ 12 kg) ⇒ Masses (spec ≤ 12 kg)
Maquette (kg) ⇒ Rover (kg)
Bras (kg) ⇒ Arm (kg)
Total ⇒ Total
Objet (g) ⇒ Object (g)
Position bras & Pente ⇒ Arm position & slope
Avant (+X) ⇒ Front (+X)
Arrière (−X) ⇒ Rear (−X)
Priorité : bras arrière ⇒ Priority: rear arm
Priorité : bras avant ⇒ Priority: front arm
Bras d ⇒ Arm d
Pente (%) ⇒ Slope (%)
Couple frein / roue (N·m) ⇒ Brake torque / wheel (N·m)
Adhérence pneus μ ⇒ Tyre grip μ
Durée mouvement (s) ⇒ Movement duration (s)
Plat 0% ⇒ Flat 0%
Rampe +15% ⇒ Ramp +15%
Descente −15% ⇒ Descent −15%
Optimiser d ⇒ Optimise d
Étape 2 : Longueurs → ⇒ Step 2: Lengths →
Tester le mouvement sur la pente ⇒ Test the movement on the slope
Implantation & saisie ⇒ Mounting & grasping
CDC 100% ⇒ SPEC 100%
CDC ⇒ spec
Retrait d ⇒ Setback d
Angle φ (°) ⇒ Angle φ (°)
Mission CDC ⇒ Spec mission
PRÊT ⇒ READY
Lancer ⇒ Start
Pause ⇒ Pause
Reset ⇒ Reset
Vitesse anim. (×) ⇒ Anim. speed (×)
Vitesse (m/s) ⇒ Speed (m/s)
Pilotage clavier (ZQSD) ⇒ Keyboard driving (ZQSD)
Clavier ACTIF (désactiver) ⇒ Keyboard ON (turn off)
Objet à saisir ⇒ Object to grasp
Diamètre (mm) ⇒ Diameter (mm)
Hauteur (mm) ⇒ Height (mm)
Sur le sol ⇒ On the ground
Sur un support ⇒ On a stand
Emplacement de l'objet ⇒ Object location
Hauteur du support (mm) ⇒ Stand height (mm)
Distance D (mm) ⇒ Distance D (mm)
Simuler saisie (F) ⇒ Simulate grasp (F)
Saisir l'objet (F) ⇒ Grasp the object (F)
Déposer dans le bac (F) ⇒ Drop in the bin (F)
Objet déjà déposé : Reset pour recommencer. ⇒ Object already dropped: Reset to start again.
Objet hors de portée du bras avec ces réglages. ⇒ Object out of the arm's reach with these settings.
Trop loin du bac : approchez le rover. ⇒ Too far from the bin: bring the rover closer.
Trop loin de l'objet : approchez le rover. ⇒ Too far from the object: bring the rover closer.
Pas assez de place pour s'aligner : reculez un peu. ⇒ Not enough room to line up: back up a little.
Objet déposé dans le bac au clavier ⇒ Object dropped in the bin by keyboard
Objet déposé dans le bac. ⇒ Object dropped in the bin.
Objet saisi au clavier ⇒ Object grasped by keyboard
Objet saisi : allez au bac. ⇒ Object grasped: go to the bin.
Mouvement en cours ⇒ Moving
Bac à portée : appuyez sur F ⇒ Bin in reach: press F
Objet à portée : appuyez sur F ⇒ Object in reach: press F
Déposer : approchez du bac ⇒ Drop: move closer to the bin
Saisir : approchez de l'objet ⇒ Grasp: move closer to the object
Suspension avant ⇒ Front suspension
4/4 ROUES ⇒ 4/4 WHEELS
Tester la suspension ⇒ Test the suspension
Arrêter le test ⇒ Stop the test
Pivot libre ⇒ Free pivot
Simuler pivot bloqué ⇒ Locked pivot
État du pivot ⇒ Pivot state
Plat ⇒ Flat
Bosse AV-G ⇒ Bump F-L
Bosse AV-D ⇒ Bump F-R
AV-G ⇒ F-L
AV-D ⇒ F-R
AR-G ⇒ R-L
AR-D ⇒ R-R
Obstacle (mm) ⇒ Obstacle (mm)
Oscillation ±12° ⇒ Oscillation ±12°
Arrêter ⇒ Stop
Focus Pivot ⇒ Focus pivot
Enregistrer l'étude ⇒ Save the study
Sauver ⇒ Save
Exporter JSON ⇒ Export JSON
Importer JSON ⇒ Import JSON
Bilan CDC (imprimer / PDF) ⇒ Spec report (print / PDF)
Bilan CDC ⇒ Spec report
Bilan ⇒ Report
Nom / note (ex: Rev 2 · Masse réelle) ⇒ Name / note (e.g. Rev 2 · Actual mass)
Connexion ⇒ Connection
Connexion… ⇒ Connecting…
Hors ligne ⇒ Offline
Connecté ⇒ Connected
Connecter le serveur ⇒ Connect the server
Déconnecter ⇒ Disconnect
Débrancher ⇒ Unplug
Aucune carte détectée ⇒ No board detected
Connecter ⇒ Connect
USB direct, sans serveur ⇒ Direct USB, no server
Fermer l'USB direct ⇒ Close direct USB
Port de l'Arduino ⇒ Arduino port
Actualiser la liste ⇒ Refresh the list
Actualiser la liste des ports ⇒ Refresh the port list
Le bras ne connaît pas encore sa position. Dégagez la zone, puis lancez le homing. ⇒ The arm does not know its position yet. Clear the area, then start homing.
Homing ⇒ Homing
Homing et capteurs ⇒ Homing and sensors
Lancer le homing ⇒ Start homing
SIMULÉ ⇒ SIMULATED
À FAIRE ⇒ TO DO
EN COURS ⇒ RUNNING
FAIT ⇒ DONE
libre ⇒ free
TOUCHÉ ⇒ TOUCHED
Bras 1 ⇒ Arm 1
Manivelle ⇒ Crank
Capteur FC1 touché ⇒ Sensor FC1 touched
Capteur FC2 touché ⇒ Sensor FC2 touched
▲ Hors de l'espace de travail : ⇒ ▲ Outside the workspace:
Prendre le plus proche : x = 1, y = 2 mm ⇒ Use the nearest point: x = 1, y = 2 mm
Espace de travail ⇒ Workspace
Hauteur sur la base ⇒ Height above the base
Circuit ⇒ Circuit
Câblage ⇒ Wiring
Vers ⇒ To
Dimensions du prototype (mm) ⇒ Prototype dimensions (mm)
marron, pas ⇒ brown, step
orange, sens ⇒ orange, direction
jaune, activation ⇒ yellow, enable
CLK−, CW−, EN− des deux TB6560 ⇒ CLK−, CW−, EN− on both TB6560
noirs, tous reliés ⇒ black, all joined
Moteurs ⇒ Motors
bleu, rouge, vert, noir ⇒ blue, red, green, black
h₀ : hauteur des cales sous les moteurs ⇒ h₀: height of the blocks under the motors
Le bras ne peut pas toucher FC1 avec ces dimensions : homing impossible. ⇒ The arm cannot touch FC1 with these dimensions: homing impossible.
Le bras ne peut pas toucher FC2 avec ces dimensions : homing impossible. ⇒ The arm cannot touch FC2 with these dimensions: homing impossible.
Le bras ne peut pas toucher FC1 et FC2 avec ces dimensions : homing impossible. ⇒ The arm cannot touch FC1 and FC2 with these dimensions: homing impossible.
Capteur FC1 ⇒ Sensor FC1
Précédent ⇒ Previous
Capteur FC2 ⇒ Sensor FC2
autre fil à GND ⇒ other wire to GND
Alimentation 12 à 24 V ⇒ 12 to 24 V power supply
+ et GND des deux TB6560 ⇒ + and GND on both TB6560
pas par l'Arduino ⇒ not through the Arduino
Viser ⇒ Aim
Point visé : y = 1 mm, écart latéral 2 mm ⇒ Aimed point: y = 1 mm, side offset 2 mm
. Hors du plan du bras : décalez le rover. ⇒ . Outside the arm plane: move the rover.
Position perdue : refaites le homing ⇒ Position lost: do the homing again
La carte a perdu sa position : mouvement arrêté, refaites le homing ⇒ The board lost its position: movement stopped, do the homing again
Ce bras n'a pas de pince : il peut viser l'objet, pas le saisir. ⇒ This arm has no gripper: it can aim at the object, not grasp it.
homing interrompu ⇒ homing interrupted
fin de course introuvable : verifier SENS et le cablage ⇒ limit switch not found: check SENS and the wiring
Commande ⇒ Command
Banc isolé ⇒ Test bench
Sur le rover ⇒ On the rover
Point ⇒ Point
Angles ⇒ Angles
Trajet ⇒ Path
Caméra ⇒ Camera
hauteur (mm) ⇒ height (mm)
avancée (mm) ⇒ reach (mm)
hauteur ⇒ height
avancée ⇒ reach
φ orientation (90° = horizontale) ⇒ φ orientation (90° = horizontal)
φ orientation ⇒ φ orientation
Orientation automatique ⇒ Automatic orientation
Pince, demi-ouverture (mm) ⇒ Gripper, half-opening (mm)
Atteignable ⇒ Reachable
Suivre les curseurs en temps réel ⇒ Follow the sliders in real time
Aller au point ⇒ Go to point
Bras 1 (°) ⇒ Arm 1 (°)
Manivelle (°) ⇒ Crank (°)
Poignet (°) ⇒ Wrist (°)
Exécuter ⇒ Run
Ajouter la position actuelle ⇒ Add current position
Exemple : carré ⇒ Example: square
Tout effacer ⇒ Clear all
Lignes droites ⇒ Straight lines
Direct moteurs ⇒ Direct motors
Vitesse en ligne droite (mm/s) ⇒ Straight-line speed (mm/s)
Répéter en boucle ⇒ Repeat in a loop
Lancer le trajet ⇒ Start the path
pause (s) ⇒ pause (s)
Pause (s) ⇒ Pause (s)
La caméra demande le serveur Python : lancez demarrer_serveur.bat, puis « Connecter le serveur ». ⇒ The camera needs the Python server: run demarrer_serveur.bat, then “Connect the server”.
Caméra n° ⇒ Camera no.
Démarrer la caméra ⇒ Start the camera
Arrêter la caméra ⇒ Stop the camera
Couleur de l'objet ⇒ Object colour
orange ⇒ orange
rouge ⇒ red
jaune ⇒ yellow
vert ⇒ green
bleu ⇒ blue
Déposer ensuite en : ⇒ Then drop at:
Calibrer la caméra ⇒ Calibrate the camera
Imprimer la mire ⇒ Print the target
à 100 % et mesurer un carré. ⇒ at 100% and measure one square.
Carré mesuré (mm) ⇒ Measured square (mm)
Montrer la mire sous des angles variés, une photo à chaque fois : ⇒ Show the target at various angles, one photo each time:
Photo ⇒ Photo
Calculer ⇒ Compute
Fixer la caméra, poser la mire à plat devant le bras, et mesurer depuis l'axe de l'épaule : ⇒ Fix the camera, lay the target flat in front of the arm, and measure from the shoulder axis:
Distance au bord (mm) ⇒ Distance to edge (mm)
Décalage à droite (mm) ⇒ Offset to the right (mm)
Enregistrer la position ⇒ Save the position
Vitesse du bras (%) ⇒ Arm speed (%)
Pose nominale ⇒ Nominal pose
Pose repliée ⇒ Folded pose
Arrêter le mouvement ⇒ Stop the movement
Plus de réglages ⇒ More settings
Essais manuels ⇒ Manual tests
Hypothèses du calcul ⇒ Calculation assumptions
Dimensions du bras (mm) ⇒ Arm dimensions (mm)
Interférence détectée ⇒ Interference detected
Corriger ⇒ Fix
STABLE ⇒ STABLE
Masse ⇒ Mass
Interf. ⇒ Interf.
Interf. : ⇒ Interf.:
Masse : ⇒ Mass:
Objet : ⇒ Object:
Départ ⇒ Start
Rampe 15% ⇒ Ramp 15%
Passage ⇒ Gap
Saisie ⇒ Grasp
Dépôt ⇒ Drop-off
Pente ⇒ Slope
Pivot α ⇒ Pivot α
Roues ⇒ Wheels
Marge mur ⇒ Wall margin
Iso ⇒ Iso
Profil ⇒ Side
Face ⇒ Front
Dessus ⇒ Top
Labels ⇒ Labels
Espace atteignable ⇒ Reachable space
Clic G : orbite • Clic D : pan • Molette : zoom ⇒ Left click: orbit • Right click: pan • Wheel: zoom
Vue 3D ⇒ 3D view
Vue 2D ⇒ 2D view
Vue 2D paramétrée du rover et du bras ⇒ 2D view of the rover and arm with parameters
Choix de la vue ⇒ Choose the view
STOP ACTIF ⇒ STOP ACTIVE
Arrêt d'urgence (Espace) ⇒ Emergency stop (Space)
Caméra : cliquez pour viser ⇒ Camera: click to aim
Agrandir ⇒ Enlarge
Agrandir ou réduire ⇒ Enlarge or reduce
Image de la caméra ⇒ Camera image
Avancer · ⇒ Drive ·
Latéral · ⇒ Sideways ·
Pivot · ⇒ Turn ·
Espace ⇒ Space
La vue 3D n'a pas pu être chargée. Rechargez la page. ⇒ The 3D view could not be loaded. Reload the page.
CONFORMITÉ CDC : ⇒ SPEC COMPLIANCE:
CONFORME ⇒ COMPLIANT
NON CONFORME ⇒ NOT COMPLIANT
Synthèse ⇒ Summary
Résultats & CDC ⇒ Results & spec
Marges en temps réel ⇒ Real-time margins
Voir les valeurs ⇒ Show the values
Marge AV ⇒ Front margin
Marge AR ⇒ Rear margin
Marge AR 15% ⇒ Rear margin 15%
Interférences ⇒ Interferences
Statut ⇒ Status
Étude dynamique du mouvement ⇒ Dynamic study of the movement
CALCUL ⇒ COMPUTED
K minimal trajet ⇒ Minimum K on path
Marge minimale ⇒ Minimum margin
Décélération frein ⇒ Brake deceleration
Instant critique ⇒ Critical time
Le test suppose une descente (sens déduit du signe de la pente). Calcul par masses ponctuelles, accélérations du bras, gravité et freinage limité par le couple aux roues et l’adhérence. Modèle à valider avec les masses et mesures réelles ; ce n’est pas une certification de sécurité. ⇒ The test assumes a descent (direction taken from the sign of the slope). Point-mass calculation with arm accelerations, gravity, and braking limited by wheel torque and grip. The model must be validated with real masses and measurements; it is not a safety certification.
Stabilité & 4 roues ⇒ Stability & 4 wheels
Facteur K ⇒ Factor K
Marges selon d ⇒ Margins versus d
Zone optimale ⇒ Best area
Conformité & Interférences ⇒ Compliance & interferences
Longueurs du bras ⇒ Arm lengths
Zone CDC 5×5 ⇒ Spec area 5×5
Portée D / AV ⇒ Range D / front
Hauteur plié ⇒ Folded height
Gabarit plié X ⇒ Folded size X
Bloqué ⇒ Blocked
Zone CDC ⇒ Spec area
Optimiser L₁,L₂,L₃ ⇒ Optimise L₁,L₂,L₃
Voir bras replié ⇒ Show folded arm
Étape 3 : Tester Mission → ⇒ Step 3: Test mission →
Étude testée ⇒ Study under test
Passage sur la bosse ⇒ Driving over the bump
Charge de la roue la moins appuyée (N) : ⇒ Load on the least loaded wheel (N):
lent ⇒ slow
normal ⇒ normal
. À 0, une roue décolle. ⇒ . At 0, a wheel lifts off.
Réglages du calcul ⇒ Calculation settings
Raideur d'une roue (N/mm) ⇒ Stiffness of one wheel (N/mm)
Valeur supposée. Pour la mesurer : poser 2 kg (20 N) au-dessus d'une roue et diviser 20 par l'écrasement en mm. ⇒ Assumed value. To measure it: put 2 kg (20 N) above a wheel and divide 20 by the compression in mm.
Jeu de l'axe + flexion (mm) ⇒ Axle play + bending (mm)
Valeur supposée. Pour la mesurer : pousser une roue avant vers le châssis à la main et noter son déplacement. ⇒ Assumed value. To measure it: push a front wheel towards the chassis by hand and note how far it moves.
Contrôles de la suspension ⇒ Suspension checks
Angle du pivot sur les 5 étapes. Rouge : une roue est levée. ⇒ Pivot angle over the 5 steps. Red: a wheel is lifted.
Contrôles de la mission ⇒ Mission checks
État de la suspension ⇒ Suspension state
Angle pivot α ⇒ Pivot angle α
Roulis AR ⇒ Rear roll
Roue levée ⇒ Lifted wheel
LIBRE ⇒ FREE
BLOQUÉ ⇒ LOCKED
EN BUTÉE ⇒ AT STOP
Charge sur chaque roue ⇒ Load on each wheel
AV gauche ⇒ front left
AV droite ⇒ front right
AR gauche ⇒ rear left
AR droite ⇒ rear right
Comparaison avec l'étude actuelle ⇒ Comparison with the current study
Fermer ⇒ Close
Études enregistrées ⇒ Saved studies
Vider ⇒ Clear
État du bras ⇒ Arm state
VIRTUEL ⇒ VIRTUAL
À l'arrêt ⇒ Stopped
Axe ⇒ Axis
Commandé ⇒ Commanded
Mesuré ⇒ Measured
θ₁ Bras 1 ⇒ θ₁ Arm 1
θ₄ Manivelle ⇒ θ₄ Crank
θ₃ Poignet ⇒ θ₃ Wrist
Pince ⇒ Gripper
Vue 2D : cliquez pour viser ⇒ 2D view: click to aim
Atteignable avec cette orientation ⇒ Reachable with this orientation
Avec une autre orientation ⇒ With another orientation
Alertes & limites ⇒ Alerts & limits
Angles (12 dernières s) ⇒ Angles (last 12 s)
trait fin : mesuré, large : commandé ⇒ thin line: measured, wide: commanded
Journal ⇒ Log
Aucune commande envoyée. ⇒ No command sent.
Rapports et logs ⇒ Reports and logs
En attente… ⇒ Waiting…
Imprimer / PDF ⇒ Print / PDF
Marges de basculement avant et arrière selon la pente ⇒ Front and rear tipping margins versus slope
Charge de la roue la moins appuyée pendant le passage de la bosse, à vitesse lente et normale ⇒ Load on the least loaded wheel while driving over the bump, at slow and normal speed
Angle du pivot demandé par le terrain sur les 5 étapes, avec les butées à 15 degrés ⇒ Pivot angle required by the ground over the 5 steps, with stops at 15 degrees
Hors portée ⇒ Out of reach
Hors de portée ⇒ Out of reach
hors de portée ⇒ out of reach
Butée FC1 ⇒ Stop FC1
Butée FC2 ⇒ Stop FC2
Limite parallélogramme ⇒ Parallelogram limit
Butée parallélogramme ⇒ Parallelogram stop
Collision base ⇒ Collision with base
Collision Dynamixel poignet / châssis ⇒ Collision wrist Dynamixel / chassis
Collision Bras 2 / châssis ⇒ Collision arm 2 / chassis
Collision pince AX-12A / châssis ⇒ Collision AX-12A gripper / chassis
Collision table / plaque de base ⇒ Collision table / base plate
Collision sol ⇒ Collision with ground
Limite poignet θ₃ ⇒ Wrist limit θ₃
Base bras chevauche le pivot avant (d_av ≥ 171 mm requis) ⇒ Arm base overlaps the front pivot (d_av ≥ 171 mm required)
Base bras dépasse le bord arrière du châssis ⇒ Arm base goes past the rear edge of the chassis
PERTE DE CONTACT ⇒ LOSS OF CONTACT
BASCULEMENT AV ⇒ FRONT TIPPING
BASCULEMENT AR ⇒ REAR TIPPING
BASCULEMENT LAT. ⇒ SIDE TIPPING
BASCULEMENT ⇒ TIPPING
Démarrage ⇒ Starting
Roulage ⇒ Driving
Freinage ⇒ Braking
Arrêt ⇒ Stopped
1 · DÉPART ⇒ 1 · START
2 · RAMPE 15% ⇒ 2 · RAMP 15%
3 · PASSAGE ⇒ 3 · GAP
4 · SAISIE ⇒ 4 · GRASP
5 · DÉPÔT ⇒ 5 · DROP-OFF
Aucune ⇒ None
approche ⇒ approach
transport ⇒ transport
au-dessus du bac ⇒ above the bin
dans le bac ⇒ in the bin
Étude active : ⇒ Active study:
=175 mm · bras vers l'avant, le rover avance de ce côté ⇒ =175 mm · arm facing front, the rover drives that way
=175 mm · bras vers l'arrière, le rover avance de ce côté ⇒ =175 mm · arm facing rear, the rover drives that way
au sol ⇒ on the ground
sur support de 60 mm ⇒ on a 60 mm stand
Position étape 1 : ⇒ Step 1 position:
centré ⇒ centred
Bras replié (déplacement) ⇒ Arm folded (driving)
CoG maquette (CAO) ⇒ Rover CoG (CAD)
PAS DE BASCULEMENT ⇒ NO TIPPING
Aucun basculement (bras replié). ⇒ No tipping (arm folded).
Phase critique : ⇒ Critical phase:
marge ⇒ margin
Risque de ⇒ Risk of
Ajuster d ⇒ Adjust d
ou réduire le couple de freinage. ⇒ or reduce the braking torque.
LÈVE ⇒ LIFTS
Gabarit bras plié ⇒ Folded arm height
Masse totale ⇒ Total mass
Saisie CDC ⇒ Spec grasping
Stable déployé (100 g) ⇒ Stable when deployed (100 g)
Stable rampe 15 % ⇒ Stable on 15% ramp
Interférences matière ⇒ Part interferences
Aucune implantation sans interférence trouvée. ⇒ No interference-free mounting found.
Vérifier les contraintes de montage avant/arrière. ⇒ Check the front/rear mounting constraints.
avant ⇒ front
arrière ⇒ rear
stable ⇒ stable
: aucune position ⇒ : no position
Option stable retenue ⇒ Stable option chosen
Aucune option stable pour tous les cas ⇒ No option is stable in every case
: bras vers ⇒ : arm facing
Résultats issus du trajet dynamique, de la pente, du freinage et des contrôles CDC. ⇒ Results from the dynamic path, slope, braking and spec checks.
Étape 1 · Basculement ⇒ Step 1 · Tipping
Étape 2 · Longueurs ⇒ Step 2 · Lengths
Optimisé pour d ⇒ Optimised for d
Plié H ⇒ Folded H
Étude # ⇒ Study #
Révision # ⇒ Revision #
Étude enregistrée : ⇒ Study saved:
conforme au CDC ⇒ meets the spec
hors CDC ⇒ outside the spec
HORS CDC ⇒ OUT OF SPEC
CDC OK ⇒ SPEC OK
Étude chargée : ⇒ Study loaded:
Effacer définitivement toutes les études enregistrées ? ⇒ Permanently delete all saved studies?
Ce fichier ne contient pas d'étude valide. ⇒ This file does not contain a valid study.
0 ÉTUDE ⇒ STUDIES: 0
2 ÉTUDES ⇒ STUDIES: 2
B (poignet) ⇒ B (wrist)
Cible : ⇒ Target:
Cible ⇒ Target
NON ⇒ NO
OUI ⇒ YES
Actuel ⇒ Current
Réf : ⇒ Ref:
Réf. ⇒ Ref.
Critère ⇒ Criterion
Masse tot. ⇒ Total mass
CDC 5×5 ⇒ Spec 5×5
Aucune étude enregistrée. ⇒ No saved study.
Les optimisations et sauvegardes apparaîtront ici. ⇒ Optimisations and saves will appear here.
Plié ⇒ Folded
Charger ⇒ Load
Comparer ⇒ Compare
Comparé ⇒ Compared
Saisie en cours ⇒ Grasping
Arrêtez le bras avant de changer ses dimensions. ⇒ Stop the arm before changing its dimensions.
Arrêtez le bras avant de changer le montage. ⇒ Stop the arm before changing the mounting.
EN COURS ⇒ RUNNING
TERMINÉ ⇒ DONE
MANUEL ⇒ MANUAL
Bras (L₁/L₂/L₃) ⇒ Arm (L₁/L₂/L₃)
Position d_av / Plié ⇒ Position d_av / folded
Masse (≤ 12 kg) ⇒ Mass (≤ 12 kg)
Marge AV / AR15 ⇒ Front / rear margin 15
Essai sur pente ⇒ Test on slope
pas de basculement ⇒ no tipping
Objet saisi ⇒ Object grasped
Mission terminée, objet déposé ⇒ Mission complete, object dropped off
Mission arrêtée : objet hors de portée du bras ⇒ Mission stopped: object out of the arm's reach
Dernière étude reprise ⇒ Last study restored
Pente ⇒ Slope
AV (mm) ⇒ Front (mm)
AR (mm) ⇒ Rear (mm)
AV ⇒ F
AR ⇒ R
▼ basculement sous 0 mm ⇒ ▼ tips below 0 mm
Point hors de portée du bras ⇒ Point out of the arm's reach
Trajet direct impossible : ⇒ Direct path impossible:
Point n° 1 : ⇒ Point no. 1:
Fermez d'abord la connexion USB directe. ⇒ Close the direct USB connection first.
Adresse du serveur invalide (voir Configuration). ⇒ Invalid server address (see Settings).
Serveur Python connecté ⇒ Python server connected
Connexion au serveur perdue : le bras a été arrêté. ⇒ Connection to the server lost: the arm was stopped.
Nouvel essai toutes les 3 s. ⇒ Retrying every 3 s.
Serveur introuvable : lancez demarrer_serveur.bat sur cet ordinateur. ⇒ Server not found: run demarrer_serveur.bat on this computer.
Point visé : ⇒ Target point:
écart latéral ⇒ side offset
. Hors du plan du bras : décalez le rover. ⇒ . Outside the arm's plane: move the rover sideways.
Aucune carte détectée : branchez l'Arduino en USB puis réessayez. ⇒ No board detected: plug the Arduino in over USB and try again.
USB direct fermé ⇒ Direct USB closed
USB direct ouvert ⇒ Direct USB open
Déconnectez d'abord le serveur Python. ⇒ Disconnect the Python server first.
USB direct disponible seulement dans Chrome ou Edge. ⇒ Direct USB is only available in Chrome or Edge.
Connexion USB impossible : ⇒ USB connection failed:
Carte débranchée. ⇒ Board unplugged.
Envoi USB : ⇒ USB send:
Arrêt d'urgence actif : levez-le avant de commander le bras. ⇒ Emergency stop active: release it before moving the arm.
Arrêt d'urgence actif. ⇒ Emergency stop active.
Arrêt d'urgence actif (Espace pour lever) ⇒ Emergency stop active (Space to release)
Faites d'abord le homing. ⇒ Do the homing first.
Homing à faire ⇒ Homing needed
Mouvement terminé ⇒ Movement complete
Le bras réel va suivre immédiatement chaque déplacement des curseurs. La zone autour du bras est-elle dégagée ? ⇒ The real arm will follow every slider move immediately. Is the area around the arm clear?
Le vrai bras va bouger. La zone est-elle dégagée ? ⇒ The real arm is about to move. Is the area clear?
Onglet caché : le bras a été arrêté. ⇒ Tab hidden: the arm was stopped.
Déplacement ⇒ Move
Dégagement ⇒ Clearing move
Aller en ⇒ Go to
pince= ⇒ gripper=
La pose repliée n'est pas atteignable avec ce montage. ⇒ The folded pose cannot be reached with this mounting.
Arrêt du mouvement ⇒ Movement stopped
Un trajet est limité à 100 points. ⇒ A path is limited to 100 points.
Aucun carré possible avec ces dimensions. ⇒ No square possible with these dimensions.
Effacer tous les points du trajet ? ⇒ Delete all points of the path?
Cliquez dans la vue 2D pour placer des points, ou ajoutez la position actuelle du bras. ⇒ Click in the 2D view to place points, or add the arm's current position.
Ajoutez au moins un point au trajet. ⇒ Add at least one point to the path.
Une boucle demande au moins deux points. ⇒ A loop needs at least two points.
Trajet de 1 point ⇒ Path with 1 point
Trajet de 4 points ⇒ Path with 4 points
, en boucle ⇒ , looped
La caméra demande le serveur Python : connectez-le d'abord. ⇒ The camera needs the Python server: connect it first.
Démarrez la caméra. ⇒ Start the camera.
Étape 1 : calibrez l'optique. ⇒ Step 1: calibrate the lens.
Étape 2 : indiquez la position de la mire. ⇒ Step 2: give the target position.
La résolution a changé : refaites la calibration. ⇒ The resolution changed: calibrate again.
Aucun objet orange visible. ⇒ No orange object visible.
Aucun objet rouge visible. ⇒ No red object visible.
Aucun objet jaune visible. ⇒ No yellow object visible.
Aucun objet vert visible. ⇒ No green object visible.
Aucun objet bleu visible. ⇒ No blue object visible.
Caméra calibrée. Démarrez-la pour détecter les objets. ⇒ Camera calibrated. Start it to detect objects.
vues ⇒ views
Décaler le rover de 10 mm vers la droite ⇒ Move the rover 10 mm to the right
Décaler le rover de 10 mm vers la gauche ⇒ Move the rover 10 mm to the left
À portée ⇒ Within reach
Objet 1 ⇒ Object 1
Saisir ⇒ Grasp
Pilotage en direct ⇒ Live control
En attente du retour de la carte… ⇒ Waiting for the board to reply…
Retour de la carte il y a 0.1 s ⇒ Last board reply 0.1 s ago
Aucune carte connectée : position simulée. ⇒ No board connected: simulated position.
Fin de course FC1 atteint ⇒ Limit switch FC1 reached
Fin de course FC2 atteint ⇒ Limit switch FC2 reached
Aucune limite active ⇒ No active limit
zone cible ⇒ target area
face avant ⇒ front face
face arrière ⇒ rear face
Objet hors de portée avec ces réglages ⇒ Object out of reach with these settings
départ ⇒ start
rampe ⇒ ramp
passage étroit ⇒ narrow gap
saisie ⇒ grasp
dépôt ⇒ drop-off
Passage lent ⇒ Slow run
Vitesse normale ⇒ Normal speed
bosse de 24 mm ⇒ 24 mm bump
décolle de 5 mm pendant 1 s ⇒ lifts 5 mm for 1 s
4 roues au sol, au moins 20 N par roue ⇒ 4 wheels on the ground, at least 20 N per wheel
4 roues au sol ⇒ 4 wheels on the ground
Le pivot ne tourne plus : vérifier l'axe, les paliers et le serrage. ⇒ The pivot no longer turns: check the axle, bearings and tightening.
Roues de 20 à 80 N/mm ⇒ Wheels from 20 to 80 N/mm
le résultat change ⇒ the result changes
Mesurer la raideur d'une roue et la saisir dans les réglages. ⇒ Measure the stiffness of one wheel and enter it in the settings.
même résultat ⇒ same result
Vitesse maxi sans décollage ⇒ Top speed without lift-off
plus de 3 m/s ⇒ more than 3 m/s
Cale de 24 mm à arête vive, à gauche ⇒ 24 mm sharp-edged block, on the left
Cale de 24 mm à arête vive ⇒ 24 mm sharp-edged block
Choc : jusqu'à 63 N sur une roue. Le calcul suppose que les roues arrivent à monter la cale. ⇒ Impact: up to 63 N on one wheel. The calculation assumes the wheels manage to climb the block.
infranchissable ⇒ cannot be crossed
Elle est aussi haute que l'axe des roues. ⇒ It is as high as the wheel axle.
Frottement roue avant / plaque sur la bosse ⇒ Front wheel / plate rubbing on the bump
la roue frotte ⇒ the wheel rubs
non, il reste 2 mm ⇒ no, 2 mm left
Jeu de 3 mm avec le pivot à 3°, moins 1 mm de jeu d'axe et de flexion. ⇒ Clearance of 3 mm with the pivot at 3°, minus 1 mm of axle play and bending.
Distance parcourue : 0 à 0,9 m ⇒ Distance travelled: 0 to 0.9 m
Contact des 4 roues sur le parcours ⇒ Contact of the 4 wheels over the course
4/4 partout ⇒ 4/4 everywhere
levée de ⇒ lifted by
Le débattement du pivot ne suffit pas pour ce parcours. ⇒ The pivot travel is not enough for this course.
Angle du pivot ⇒ Pivot angle
bloqué, il faudrait 5° ⇒ locked, 5° would be needed
3° sur 15° ⇒ 3° out of 15°
sur 15° ⇒ out of 15°
Roue la moins chargée ⇒ Least loaded wheel
Presque plus d'appui : cette roue risque de patiner ou de se lever. ⇒ Almost no load: this wheel may slip or lift.
Obstacle de 42 mm à gauche puis à droite ⇒ 42 mm obstacle on the left then the right
4/4, pivot à 6° ⇒ 4/4, pivot at 6°
Obstacle trop haut : le pivot est en butée. ⇒ Obstacle too high: the pivot is at its stop.
Obstacle maxi avant la butée ⇒ Largest obstacle before the stop
Jeu entre roue avant et plaque arrière ⇒ Clearance between front wheel and rear plate
Jeu faible : un peu de flexion ou de jeu dans l'axe suffit pour frotter. Écarter les roues ou couper les coins de la plaque. ⇒ Small clearance: a little bending or axle play is enough to rub. Move the wheels apart or cut the plate corners.
Base du bras et pivot ⇒ Arm base and pivot
la base bloque le pivot ⇒ the base blocks the pivot
séparés ⇒ separate
Augmenter d_av à 171 mm ou plus. ⇒ Increase d_av to 171 mm or more.
Garde au sol sous les moteurs ⇒ Ground clearance under the motors
Un moteur passe très près du sol. ⇒ One motor passes very close to the ground.
Sens de marche ⇒ Driving direction
bras devant (avant du rover) ⇒ arm first (rover front)
bras devant (arrière du rover) ⇒ arm first (rover rear)
Saisie de l'objet ⇒ Object grasp
atteinte ⇒ reached
Changer D, d_av ou les longueurs dans le Dimensionnement. ⇒ Change D, d_av or the lengths in Arm sizing.
Mouvements du bras ⇒ Arm movements
tous possibles ⇒ all possible
une position n'est pas possible ⇒ one position is not possible
À revoir : ⇒ To review:
Distance mini au support ⇒ Smallest distance to the stand
Distance mini à l'objet ⇒ Smallest distance to the object
Après la saisie, le rover recule et contourne le support. ⇒ After grasping, the rover backs up and goes around the stand.
L'objet est au sol : une fois saisi, la voie est libre. ⇒ The object is on the ground: once grasped, the way is clear.
Distance mini aux murs et bords ⇒ Smallest distance to walls and edges
Marge avant basculement ⇒ Margin before tipping
1 DÉFAUT ⇒ 1 FAULT
2 DÉFAUTS ⇒ 2 FAULTS
1 À SURVEILLER ⇒ 1 TO WATCH
AUCUN DÉFAUT ⇒ NO FAULT
1 défaut ⇒ 1 fault
2 défauts ⇒ 2 faults
1 à surveiller ⇒ 1 to watch
aucun défaut ⇒ no fault
X (vertical) ⇒ X (vertical)
Z (moteurs) ⇒ Z (motors)
roue avant ⇒ front wheel
Mouvement arrêté ⇒ Movement stopped
Page fermée : mouvement arrêté ⇒ Page closed: movement stopped
Faites d'abord le homing (prise d'origine) : la carte ne connaît pas encore la position du bras. ⇒ Do the homing first: the board does not know the arm position yet.
Une autre commande a été reçue pendant le calcul du trajet. ⇒ Another command arrived while the path was being computed.
Pose refusée : ⇒ Pose refused:
ARRÊT D'URGENCE ⇒ EMERGENCY STOP
Arrêt d'urgence levé ⇒ Emergency stop released
Carte déconnectée : retour au bras virtuel ⇒ Board disconnected: back to the virtual arm
Pilotage en direct bloqué : ⇒ Live control blocked:
La carte ne répond plus : mouvement arrêté ⇒ The board stopped replying: movement stopped
Le bras ne suit pas la consigne (écart 5°) : mouvement arrêté ⇒ The arm is not following the command (error 5°): movement stopped
Prise d'origine sans réponse : vérifiez les fins de course ⇒ Homing got no reply: check the limit switches
Homing terminé ⇒ Homing complete
Carte débranchée ⇒ Board unplugged
Aucun trajet trouvé. ⇒ No path found.
L'objet est décalé de 10 mm vers la droite. Le bras ne pivote pas : déplacez le rover (ou l'objet) de 10 mm pour l'aligner, puis recommencez. ⇒ The object is 10 mm off to the right. The arm does not turn: move the rover (or the object) by 10 mm to line it up, then try again.
L'objet est décalé de 10 mm vers la gauche. Le bras ne pivote pas : déplacez le rover (ou l'objet) de 10 mm pour l'aligner, puis recommencez. ⇒ The object is 10 mm off to the left. The arm does not turn: move the rover (or the object) by 10 mm to line it up, then try again.
Diamètre de 60 mm non saisissable : la pince accepte de 20 à 46 mm. ⇒ A 60 mm diameter cannot be grasped: the gripper accepts 20 to 46 mm.
Levée ⇒ Lift
Approche ⇒ Approach
Descente ⇒ Descent
Fermeture ⇒ Closing
Ouverture ⇒ Opening
Objet non saisissable à cette position. ⇒ Object cannot be grasped at this position.
Il faut au moins 8 vues de la mire (3 enregistrées). ⇒ At least 8 views of the target are needed (3 saved).
Calibration trop imprécise (2 px). Reprenez des vues nettes et variées. ⇒ Calibration too inaccurate (2 px). Take sharp and varied views again.
Calibrez d'abord l'optique de la caméra. ⇒ Calibrate the camera lens first.
Position de la mire non trouvée. ⇒ Target position not found.
Position imprécise (2 px). Vérifiez que la mire est bien plate. ⇒ Inaccurate position (2 px). Check that the target is flat.
Caméra n° 0 introuvable ou déjà utilisée par une autre application. ⇒ Camera no. 0 not found or already used by another application.
La caméra ne fournit plus d'image. ⇒ The camera no longer provides an image.
Position de l'objet instable : attendez qu'il soit immobile et bien éclairé. ⇒ Object position unstable: wait until it is still and well lit.
Démarrez d'abord la caméra. ⇒ Start the camera first.
Mire non détectée : montrez-la en entier, nette et sans reflet. ⇒ Target not detected: show it fully, sharp and without glare.
Vue trop proche d'une précédente : déplacez ou inclinez davantage la mire. ⇒ View too close to a previous one: move or tilt the target more.
La résolution de la caméra a changé : refaites la calibration optique. ⇒ The camera resolution changed: calibrate the lens again.
La caméra n'est pas calibrée. ⇒ The camera is not calibrated.
La caméra est arrêtée. ⇒ The camera is stopped.
Vue 3 enregistrée (8 minimum, 12 conseillées). ⇒ View 3 saved (8 minimum, 12 recommended).
Optique calibrée : erreur moyenne 0.5 px. ⇒ Lens calibrated: mean error 0.5 px.
Caméra positionnée par rapport au bras (erreur 0.5 px). ⇒ Camera positioned relative to the arm (error 0.5 px).
introuvable. Branchez la carte puis actualisez la liste. ⇒ not found. Plug in the board, then refresh the list.
Impossible d'ouvrir ⇒ Cannot open
: fermez le moniteur série de l'Arduino IDE. ⇒ : close the Arduino IDE serial monitor.
Point hors de portée du bras (distance 600 mm, maximum 450 mm). ⇒ Point out of the arm's reach (distance 600 mm, maximum 450 mm).
refusé : ⇒ refused:
butée FC1 ⇒ stop FC1
butée FC2 ⇒ stop FC2
limite du parallélogramme ⇒ parallelogram limit
collision du bras avec le châssis ⇒ arm collision with the chassis
collision de la pince avec le châssis ⇒ gripper collision with the chassis
butée du parallélogramme ⇒ parallelogram stop
limite du poignet θ₃ ⇒ wrist limit θ₃
Saisie en ⇒ Grasp at
Réglages du bras, du rover et de l'application ⇒ Settings for the arm, the rover and the application
Machine ⇒ Machine
Performance ⇒ Performance
Sécurité ⇒ Safety
Interface ⇒ Interface
Rubriques ⇒ Sections
Configuration de la connexion ⇒ Connection settings
Liaison entre la page, le serveur Python et l'Arduino ⇒ Link between the page, the Python server and the Arduino
Adresse du serveur ⇒ Server address
Laisser vide pour l'adresse habituelle : 127.0.0.1:8000. ⇒ Leave empty for the usual address: 127.0.0.1:8000.
Port série de l'Arduino ⇒ Arduino serial port
À choisir à la connexion ⇒ Choose when connecting
(enregistré) ⇒ (saved)
« Tester la liaison » liste les cartes branchées. ⇒ “Test the link” lists the plugged-in boards.
Vitesse de la liaison (bauds) ⇒ Link speed (baud)
Pour l'USB direct seulement. Le programme Arduino du projet utilise 115200. ⇒ For direct USB only. The project's Arduino program uses 115200.
Tester la liaison ⇒ Test the link
Test en cours… ⇒ Testing…
Serveur trouvé, aucune carte branchée. ⇒ Server found, no board plugged in.
Serveur trouvé, 1 carte détectée. ⇒ Server found, 1 board detected.
Serveur trouvé, 2 cartes détectées. ⇒ Server found, 2 boards detected.
Serveur introuvable. Lancez demarrer_serveur.bat sur cet ordinateur, puis réessayez. ⇒ Server not found. Run demarrer_serveur.bat on this computer, then try again.
Connexion automatique ⇒ Automatic connection
Se connecter au serveur, puis au port choisi, en ouvrant le Contrôle du bras ⇒ Connect to the server, then to the chosen port, when Arm control opens
Reconnexion automatique ⇒ Automatic reconnection
Réessayer toutes les 3 s si la liaison avec le serveur est perdue ⇒ Retry every 3 s if the link with the server is lost
Dimensions et masses ⇒ Dimensions and masses
Valeurs de l'étude, pour tous les modules sauf le contrôle du bras, qui a ses propres dimensions. À mettre à jour quand vous mesurez le vrai rover ⇒ Study values, for every module except arm control, which has its own dimensions. Update them when you measure the real rover
L₁, bras 1 (mm) ⇒ L₁, arm 1 (mm)
L₂, bras 2 (mm) ⇒ L₂, arm 2 (mm)
L₃, poignet à pince (mm) ⇒ L₃, wrist to gripper (mm)
a, manivelle (mm) ⇒ a, crank (mm)
h₀, hauteur de l'épaule (mm) ⇒ h₀, shoulder height (mm)
Masse du rover sans bras (kg) ⇒ Rover mass without arm (kg)
Masse du bras (kg) ⇒ Arm mass (kg)
Vitesses et affichage ⇒ Speeds and display
Valeurs prises à l'ouverture du simulateur ⇒ Values used when the simulator opens
Vitesse du rover en mission (m/s) ⇒ Rover speed in mission (m/s)
Vitesse de l'animation de mission (×) ⇒ Mission animation speed (×)
Qualité de la vue 3D ⇒ 3D view quality
Haute : image nette et ombres ⇒ High: sharp image and shadows
Moyenne : ombres, image allégée ⇒ Medium: shadows, lighter image
Basse : sans ombres, pour un ordinateur lent ⇒ Low: no shadows, for a slow computer
Protections du bras ⇒ Arm protections
Ces réglages limitent les commandes envoyées depuis cette interface ⇒ These settings limit the commands sent from this interface
Vitesse maximale du bras (%) ⇒ Maximum arm speed (%)
Le curseur de vitesse ne pourra pas dépasser cette valeur. ⇒ The speed slider cannot go above this value.
Confirmer chaque mouvement du vrai bras ⇒ Confirm every move of the real arm
Demander si la zone est dégagée avant un point, un trajet ou le homing ⇒ Ask whether the area is clear before a point, a path or homing
Arrêter si l'onglet est caché ⇒ Stop if the tab is hidden
Le vrai bras s'arrête si vous changez d'onglet ou réduisez la fenêtre ⇒ The real arm stops if you switch tabs or minimise the window
Le bouton STOP et la touche Espace arrêtent le bras depuis l'écran. Ils ne remplacent pas l'arrêt d'urgence physique, qui coupe l'alimentation des moteurs. ⇒ The STOP button and the Space key stop the arm from the screen. They do not replace the physical emergency stop, which cuts the motor power.
Personnalisation de l'interface ⇒ Interface customisation
Thème ⇒ Theme
Langue ⇒ Language
Français ⇒ Français
Thème et langue sont appliqués tout de suite ⇒ Theme and language are applied immediately
Notifications ⇒ Notifications
Afficher les messages d'information. Les erreurs restent toujours visibles ⇒ Show information messages. Errors always stay visible
Sons ⇒ Sounds
Émettre un son pour les erreurs, l'arrêt d'urgence et les fins de course ⇒ Play a sound for errors, the emergency stop and the limit switches
Animations ⇒ Animations
Activer les transitions de l'interface ⇒ Turn on interface transitions
Réinitialiser ⇒ Reset
Enregistrer ⇒ Save
Enregistrer et connecter ⇒ Save and connect
Modifications non enregistrées ⇒ Unsaved changes
Réglages enregistrés. ⇒ Settings saved.
Valeurs d'origine remises dans cet onglet. Enregistrez pour les garder. ⇒ Default values restored in this tab. Save to keep them.
Adresse invalide. Exemple : 127.0.0.1:8000 ⇒ Invalid address. Example: 127.0.0.1:8000
Une valeur est hors limites : elle doit être entre 80 et 500. ⇒ A value is out of range: it must be between 80 and 500.
Langue de la page ⇒ Page language
Sommaire ⇒ Contents
Nouvelles dimensions enregistrées : arrêtez le bras pour les appliquer. ⇒ New dimensions saved: stop the arm to apply them.
Réglages mis à jour ⇒ Settings updated
Changer de langue recharge la page et coupe la liaison avec le bras. Continuer ? ⇒ Changing the language reloads the page and cuts the link with the arm. Continue?
Monter ⇒ Move up
Supprimer ⇒ Delete
du point 1 ⇒ of point 1
xm du point 1 ⇒ xm of point 1
ym du point 1 ⇒ ym of point 1
phi du point 1 ⇒ phi of point 1
pince du point 1 ⇒ gripper of point 1
pause du point 1 ⇒ pause of point 1
`;

/** Traduit un texte français si l'anglais est choisi ; sinon le rend tel quel. */
const traduire = (() => {
  if (Reglages.langue !== "en") return s => s;
  const NOMBRE = /\d+(?:[.,]\d+)?/g, propre = s => s.replace(/\s+/g, " ").trim();
  const dico = new Map();
  for (const l of DICO_EN.split("\n")) {
    const i = l.indexOf(" ⇒ ");
    if (i > 0) dico.set(propre(l.slice(0, i)).replace(NOMBRE, "\u0001"), propre(l.slice(i + 3)).replace(NOMBRE, "\u0001"));
  }
  const cles = [...dico.keys()].filter(k => /\p{L}{2}/u.test(k)).sort((a, b) => b.length - a.length);
  const morceaux = new RegExp(cles.map(k => (/^\p{L}/u.test(k) ? "(?<![\\p{L}_])" : "") + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (/\p{L}$/u.test(k) ? "(?![\\p{L}_])" : "")).join("|"), "gu");
  const memoire = new Map();
  return s => {
    if (typeof s === "string" && /^\d+,\d+ m\/s$/.test(s)) return s.replace(",", ".");
    if (typeof s !== "string" || !/\p{L}{2}/u.test(s)) return s;
    const [, debut, coeur, fin] = s.match(/^(\s*)([\s\S]*?)(\s*)$/), nombres = coeur.match(NOMBRE) || [];
    const modele = propre(coeur).replace(NOMBRE, "\u0001");
    let en = memoire.get(modele);
    if (en === undefined) { en = dico.get(modele) ?? modele.replace(morceaux, m => dico.get(m)); if (memoire.size < 5000) memoire.set(modele, en); }
    let i = 0;
    return debut + en.replace(/\u0001/g, () => (nombres[i++] || "").replace(",", ".")) + fin;
  };
})();

if (Reglages.langue === "en") (() => {
  const ATTRIBUTS = ["title", "aria-label", "placeholder", "alt"], faits = new WeakMap(), attente = new Set();
  const exclu = e => !e || e.closest('script, style, [translate="no"]');
  function texte(n) {
    if (faits.get(n) === n.nodeValue || exclu(n.parentElement)) return;
    const t = traduire(n.nodeValue); faits.set(n, t);
    if (t !== n.nodeValue) n.nodeValue = t;
  }
  function attribut(e, a) {
    const v = e.getAttribute(a), f = faits.get(e) || {};
    if (v === null || f[a] === v || exclu(e)) return;
    f[a] = traduire(v); faits.set(e, f);
    if (f[a] !== v) e.setAttribute(a, f[a]);
  }
  function parcourir(n, dernier) {
    if (n.nodeType === 3) { n === dernier ? attente.add(n) : texte(n); return; }
    if (n.nodeType !== 1) return;
    for (const a of ATTRIBUTS) attribut(n, a);
    for (const c of n.childNodes) parcourir(c, dernier);
  }
  new MutationObserver(l => {
    // Pendant le chargement, le tout dernier texte peut être encore incomplet : on attend la suite
    let dernier = null;
    if (document.readyState === "loading") { dernier = document.documentElement; while (dernier.lastChild) dernier = dernier.lastChild; }
    for (const n of [...attente]) if (n !== dernier) { attente.delete(n); if (n.isConnected) texte(n); }
    for (const m of l) {
      if (m.type === "childList") for (const n of m.addedNodes) parcourir(n, dernier);
      else if (m.type === "characterData") parcourir(m.target, dernier);
      else attribut(m.target, m.attributeName);
    }
  }).observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRIBUTS });
  document.addEventListener("DOMContentLoaded", () => { attente.clear(); parcourir(document.documentElement, null); });

  // Textes dessinés dans les graphiques et la vue 2D
  const C = CanvasRenderingContext2D.prototype;
  for (const f of ["fillText", "strokeText", "measureText"]) { const o = C[f]; C[f] = function (t, ...r) { return o.call(this, traduire(String(t)), ...r); }; }
  for (const f of ["alert", "confirm"]) { const o = window[f].bind(window); window[f] = t => o(traduire(String(t))); }
})();
