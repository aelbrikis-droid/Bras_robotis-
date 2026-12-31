# E-GUARD : Rover d'intervention

Groupe 7, EMINES (UM6P). Site d'étude du rover et de commande de son bras.

- **Site en ligne** (études et simulation) : https://aelbrikis-droid.github.io/Bras_robotis-/
- **Commande du vrai bras** : lancer le serveur Python sur l'ordinateur relié à l'Arduino.

## Piloter le bras

1. Installer Python 3.10 ou plus. Double-cliquer sur `demarrer_serveur.bat` : la première fois, il installe le nécessaire (Internet requis). La page s'ouvre sur http://127.0.0.1:8000.
2. Ouvrir **Contrôle du bras**. Sans carte, le serveur anime un bras virtuel : idéal pour s'entraîner.
3. Brancher l'Arduino, cliquer sur ↻, choisir le port, puis **Connecter**.
4. Dégager la zone et cliquer sur **Lancer le homing** : le bras va toucher les capteurs FC1 et FC2, qui passent au rouge dans la page. Aucun mouvement n'est accepté avant.
5. Commander par point, angles, trajet ou caméra. Avec un vrai bras, « Suivre les curseurs en temps réel » est désactivé au départ.

Ce module montre le prototype réalisé, sans pince, avec ses propres dimensions (« Dimensions du prototype », où h₀ est la hauteur des cales en bois sous les moteurs) ; les autres modules gardent celles de l'étude, avec la pince. Le volume bleu est l'espace de travail du bout du bras (point B) : un point en dehors est refusé.

La 3D suit les pas envoyés aux moteurs, il n'y a pas de codeur : elle est juste après le homing. Si un moteur est bloqué ou poussé, refaire le homing. Si un capteur est touché loin de sa position prévue, la carte s'arrête et demande un nouveau homing.

Les boutons sous la vue donnent la 3D ou la 2D. La 2D montre le rover et le bras de profil, aux cotes de la CAO, avec le paramétrage du rapport : x vers le haut, y vers la gauche, angles θ₁ à θ₄. La zone bleue est l'espace atteignable ; dans le dimensionnement, les points de la zone cible sont verts si la pince peut y saisir l'objet, rouges sinon. Dans le contrôle du bras, cliquer dans la vue 2D place la cible, et le choix « Banc isolé » ou « Sur le rover », à gauche, vaut pour les deux vues et pour les collisions.

Dans la mission, le rover avance toujours du côté du bras. « Objet à saisir » règle le diamètre (20 à 45 mm), la hauteur (40 à 150 mm), la distance et l'emplacement, au sol ou sur un support de 10 à 120 mm. Avec un support, le rover recule après la saisie et le contourne pour aller au bac ; au clavier, le support, l'objet et le bac le bloquent, et la touche F saisit l'objet puis le dépose dans le bac quand le rover en est assez proche. Les roues tournent selon la loi des roues mecanum (galets en X, comme dans la CAO). « Tester la suspension » le fait passer sur la bosse de 24 mm de la rampe, à 0,10 m/s puis à la vitesse réglée. Ce passage est un calcul dynamique : masses et inerties de la CAO, élasticité des roues, chocs et décollage. Le bilan à droite liste chaque point : contact des roues, angle du pivot, charge par roue, jeux et garde au sol. « Simuler pivot bloqué » montre ce qui se passe si le pivot ne tourne plus. La raideur des roues et le jeu de l'axe sont des valeurs supposées : remplacez-les par vos mesures dans « Réglages du calcul ». Les autres contrôles et l'animation de la mission restent statiques.

## Configuration, aide et langues

- **Configuration** règle la liaison, les dimensions et masses, les vitesses, la qualité 3D, les protections du bras et l'interface. Les réglages restent dans le navigateur ; les dimensions et masses sont celles de l'étude en cours.
- **Présentation** : Ctrl + Maj + P, depuis n'importe quelle page, montre toutes les options une par une, sans texte (flèches ← →, Échap pour fermer). Ctrl + Maj + D lance la démonstration du bras (homing, point, carré). Avec le vrai bras, une confirmation est demandée et la vitesse est limitée à 30 %. Dans Firefox, Ctrl + Maj + P est pris par le navigateur : utiliser le bouton de la page Aide.
- **Aide** explique chaque option, **À propos** présente le projet.
- Le bouton **EN / FR** change la langue. L'interface est écrite en français ; `js/langue.js` contient la traduction, une ligne « français ⇒ anglais » par texte. Après l'ajout ou la modification d'un texte, ajouter sa ligne, sinon il reste en français. Les pages Aide et À propos contiennent directement les deux langues.

## Préparer l'Arduino

Le programme est `arduino/bras_eguard/bras_eguard.ino`. Les réglages sont en haut du fichier et **doivent être vérifiés sur votre montage** :

| Réglage | Valeur supposée |
|---|---|
| Carte | Arduino Mega 2560 et deux drivers TB6560 |
| CLK+ (pas) de θ₁ et θ₄, fils marron | 4 et 7 |
| CW+ (sens) de θ₁ et θ₄, fils orange | 3 et 6 |
| EN+ de θ₁ et θ₄, fils jaunes | 2 et 5 |
| CLK−, CW−, EN−, fils noirs | tous reliés à GND de l'Arduino |
| Capteurs FC1 et FC2 | 52 et 53, autre fil à GND |
| `EN_ACTIF` | `LOW` ; mettre `HIGH` si les moteurs restent libres |
| `MICROPAS`, `REDUCTION` | 16 micropas, prise directe. `MICROPAS` doit être égal au réglage des DIP des deux TB6560 : suivre le tableau imprimé sur la carte, il change selon les modèles |
| `SENS` | mettre -1 si un axe tourne à l'envers |
| Courant | à régler sur chaque TB6560 selon la plaque des moteurs |

Premier essai : bras démonté ou soutenu, vitesse à 10 %, une main sur l'interrupteur d'alimentation. Contrôler d'abord le sens de chaque axe et l'action de chaque fin de course.

## Calibrer la caméra

1. Onglet **Caméra**, « Calibrer la caméra » : imprimer la mire à 100 % et mesurer un carré.
2. Prendre au moins 8 photos de la mire sous des angles variés, puis **Calculer**.
3. Fixer la caméra. Poser la mire à plat devant le bras, bord « côté bras » vers lui, mesurer la distance depuis l'axe de l'épaule, puis **Enregistrer la position**. Refaire cette étape si la caméra bouge.
4. Choisir la couleur et la hauteur de l'objet : les objets détectés apparaissent avec leur position et un bouton **Viser**, qui place le bout du bras au-dessus.

## Limites et sécurité

- Le bras travaille dans **un seul plan vertical** (pas de rotation de la base). Un objet à plus de 8 mm sur le côté est refusé : la page indique de combien déplacer le rover.
- Le bras s'arrête si la page se ferme, si la carte ne répond plus ou s'il ne suit pas sa consigne.
- La touche Espace déclenche l'arrêt d'urgence, mais **ne remplace pas un vrai interrupteur sur l'alimentation des moteurs**.

## Vérifier le code

```
.venv\Scripts\python -m pip install pytest httpx
.venv\Scripts\python -m pytest serveur/tests
```
