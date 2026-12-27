"""Caméra calibrée : étalonnage par mire ChArUco, puis détection d'objets colorés en coordonnées du bras."""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import cv2
import numpy as np

COLONNES, LIGNES = 7, 5
CARRE = 30.0        # mm, taille imprimée par défaut
MARQUEUR = 22.0
VUES_MIN = 8
FICHIER = Path(__file__).with_name("calibration.json")

# Plages HSV (OpenCV : teinte 0-179)
COULEURS = {
    "rouge": [((0, 110, 70), (9, 255, 255)), ((171, 110, 70), (179, 255, 255))],
    "orange": [((10, 130, 90), (21, 255, 255))],
    "jaune": [((22, 110, 90), (34, 255, 255))],
    "vert": [((38, 70, 50), (85, 255, 255))],
    "bleu": [((92, 100, 50), (128, 255, 255))],
}


class ErreurVision(Exception):
    pass


def mire(carre: float = CARRE) -> cv2.aruco.CharucoBoard:
    dico = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
    return cv2.aruco.CharucoBoard((COLONNES, LIGNES), carre, carre * MARQUEUR / CARRE, dico)


def image_mire() -> bytes:
    px = 354  # 30 mm à 300 points par pouce
    ok, png = cv2.imencode(".png", mire().generateImage((COLONNES * px, LIGNES * px), marginSize=0, borderBits=1))
    return png.tobytes()


class Calibration:
    """Repère de travail : P = (ym vers l'avant, zm vers la droite, h hauteur au-dessus du plan), en mm."""

    def __init__(self):
        self.K = self.dist = None           # optique
        self.R = self.centre = None         # pose : rotation caméra -> travail, centre de la caméra
        self.taille: tuple[int, int] | None = None
        self.erreur: float | None = None

    @property
    def optique(self) -> bool:
        return self.K is not None

    @property
    def prete(self) -> bool:
        return self.optique and self.R is not None

    def calibrer_optique(self, vues, taille, carre: float) -> float:
        if len(vues) < VUES_MIN:
            raise ErreurVision(f"Il faut au moins {VUES_MIN} vues de la mire ({len(vues)} enregistrées).")
        objets, images = [], []
        for coins, ids in vues:
            o, i = mire(carre).matchImagePoints(coins, ids)
            objets.append(o)
            images.append(i)
        erreur, K, dist, _, _ = cv2.calibrateCamera(objets, images, taille, None, None, flags=cv2.CALIB_FIX_K3)
        if not np.isfinite(erreur) or erreur > 3:
            raise ErreurVision(f"Calibration trop imprécise ({erreur:.1f} px). Reprenez des vues nettes et variées.")
        self.K, self.dist, self.taille, self.erreur = K, dist, taille, float(erreur)
        self.R = self.centre = None
        return self.erreur

    def calibrer_pose(self, coins, ids, carre: float, distance: float, decalage: float) -> float:
        """La mire est à plat, bas de la mire côté bras. distance : axe d'épaule -> bord proche ;
        decalage : milieu de la mire par rapport au plan du bras (positif à droite)."""
        if not self.optique:
            raise ErreurVision("Calibrez d'abord l'optique de la caméra.")
        objet, image = mire(carre).matchImagePoints(coins, ids)
        ok, r, t = cv2.solvePnP(objet, image, self.K, self.dist)
        if not ok:
            raise ErreurVision("Position de la mire non trouvée.")
        proj, _ = cv2.projectPoints(objet, r, t, self.K, self.dist)
        erreur = float(np.sqrt(np.mean(np.sum((proj.reshape(-1, 2) - image.reshape(-1, 2)) ** 2, axis=1))))
        if erreur > 4:
            raise ErreurVision(f"Position imprécise ({erreur:.1f} px). Vérifiez que la mire est bien plate.")
        Rc = cv2.Rodrigues(r)[0]
        # Axes de la mire (x à droite, y vers le bas de la feuille, z dans la feuille) exprimés en (ym, zm, h)
        A = np.array([[0, -1, 0], [1, 0, 0], [0, 0, -1]], float)
        origine = np.array([distance + LIGNES * carre, decalage - COLONNES * carre / 2, 0.0])
        self.R = A @ Rc.T
        self.centre = origine + A @ (-Rc.T @ t.ravel())
        return erreur

    def vers_plan(self, u: float, v: float, hauteur: float) -> tuple[float, float]:
        """Pixel -> (ym, zm) sur le plan horizontal situé à cette hauteur."""
        x, y = cv2.undistortPoints(np.array([[[u, v]]], float), self.K, self.dist)[0, 0]
        d = self.R @ np.array([x, y, 1.0])
        if abs(d[2]) < 1e-6:
            raise ErreurVision("Ce point ne rencontre pas le plan de travail.")
        k = (hauteur - self.centre[2]) / d[2]
        if k <= 0:
            raise ErreurVision("Ce point ne rencontre pas le plan de travail.")
        p = self.centre + k * d
        return float(p[0]), float(p[1])

    def vers_image(self, ym: float, zm: float, h: float) -> tuple[int, int] | None:
        c = self.R.T @ (np.array([ym, zm, h], float) - self.centre)
        if c[2] <= 1:
            return None
        u, v = cv2.projectPoints(c.reshape(1, 1, 3), np.zeros(3), np.zeros(3), self.K, self.dist)[0][0, 0]
        return (int(u), int(v)) if abs(u) < 1e4 and abs(v) < 1e4 else None

    def enregistrer(self, fichier: Path = FICHIER) -> None:
        fichier.write_text(json.dumps({
            "K": self.K.tolist(), "dist": self.dist.tolist(), "taille": self.taille, "erreur": self.erreur,
            "R": self.R.tolist() if self.R is not None else None,
            "centre": self.centre.tolist() if self.centre is not None else None}, indent=1), encoding="utf-8")

    def charger(self, fichier: Path = FICHIER) -> None:
        if not fichier.exists():
            return
        try:
            d = json.loads(fichier.read_text(encoding="utf-8"))
            self.K, self.dist = np.array(d["K"], float), np.array(d["dist"], float)
            self.taille, self.erreur = tuple(d["taille"]), d["erreur"]
            if d.get("R"):
                self.R, self.centre = np.array(d["R"], float), np.array(d["centre"], float)
        except (ValueError, KeyError, TypeError):
            self.__init__()


def detecter(image, couleur: str, aire_min: int = 250) -> list[tuple[float, float, np.ndarray]]:
    """Centres (u, v) et contours des taches de la couleur choisie, de la plus grande à la plus petite."""
    hsv = cv2.cvtColor(cv2.GaussianBlur(image, (5, 5), 0), cv2.COLOR_BGR2HSV)
    masque = np.zeros(hsv.shape[:2], np.uint8)
    for bas, haut in COULEURS[couleur]:
        masque |= cv2.inRange(hsv, bas, haut)
    noyau = np.ones((5, 5), np.uint8)
    masque = cv2.morphologyEx(cv2.morphologyEx(masque, cv2.MORPH_OPEN, noyau), cv2.MORPH_CLOSE, noyau)
    contours, _ = cv2.findContours(masque, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    trouves = []
    for c in sorted(contours, key=cv2.contourArea, reverse=True)[:6]:
        if cv2.contourArea(c) < aire_min:
            break
        m = cv2.moments(c)
        trouves.append((m["m10"] / m["m00"], m["m01"] / m["m00"], c))
    return trouves


class Camera:
    def __init__(self, fichier: Path = FICHIER):
        self.fichier = fichier
        self.calib = Calibration()
        self.calib.charger(fichier)
        self.couleur = "orange"
        self.hauteur_objet = 80.0
        self.carre = CARRE
        self.vues: list = []
        self.objets: list[dict] = []
        self.active = False
        self.erreur: str | None = None
        self.taille: tuple[int, int] | None = None
        self.numero = 0
        self._image = self._jpeg = None
        self._historique: list[tuple[float, list[dict]]] = []
        self._fil: threading.Thread | None = None
        self._stop = threading.Event()
        self._verrou = threading.Lock()

    # ---------------------------------------------------------------- capture
    def demarrer(self, index: int = 0) -> None:
        self.arreter()
        source = cv2.VideoCapture(index, cv2.CAP_DSHOW) if hasattr(cv2, "CAP_DSHOW") and cv2.getBuildInformation().find("DirectShow") > 0 \
            else cv2.VideoCapture(index)
        if not source.isOpened():
            source.release()
            raise ErreurVision(f"Caméra n° {index} introuvable ou déjà utilisée par une autre application.")
        if self.calib.taille:
            source.set(cv2.CAP_PROP_FRAME_WIDTH, self.calib.taille[0])
            source.set(cv2.CAP_PROP_FRAME_HEIGHT, self.calib.taille[1])
        self._stop.clear()
        self.erreur, self.active = None, True
        self._fil = threading.Thread(target=self._boucle, args=(source,), daemon=True)
        self._fil.start()

    def arreter(self) -> None:
        self._stop.set()
        if self._fil and self._fil is not threading.current_thread():
            self._fil.join(timeout=3)
        self._fil, self.active, self.objets, self._historique = None, False, [], []

    def _boucle(self, source) -> None:
        echecs = 0
        try:
            while not self._stop.is_set():
                ok, image = source.read()
                if not ok:
                    echecs += 1
                    if echecs > 25:
                        self.erreur = "La caméra ne fournit plus d'image."
                        break
                    time.sleep(0.04)
                    continue
                echecs = 0
                self.traiter(image)
        except cv2.error as e:
            self.erreur = f"Erreur de traitement d'image : {e}"
        finally:
            source.release()
            self.active, self.objets = False, []

    def traiter(self, image) -> None:
        h, l = image.shape[:2]
        self.taille = (l, h)
        calib, vue = self.calib, image.copy()
        exploitable = calib.prete and calib.taille == self.taille
        objets = []
        for n, (u, v, contour) in enumerate(detecter(image, self.couleur), 1):
            cv2.drawContours(vue, [contour], -1, (40, 220, 40), 2)
            cv2.drawMarker(vue, (int(u), int(v)), (0, 0, 255), cv2.MARKER_CROSS, 18, 2)
            texte = str(n)
            if exploitable:
                try:
                    # Le centre visible correspond au milieu de l'objet, à mi-hauteur au-dessus du plan
                    ym, zm = calib.vers_plan(u, v, self.hauteur_objet / 2)
                    objets.append({"n": n, "ym": round(ym, 1), "zm": round(zm, 1)})
                    texte = f"{n}: {ym:.0f}, {zm:+.0f} mm"
                except ErreurVision:
                    pass
            x, y = int(u) + 12, max(18, int(v) - 12)
            cv2.putText(vue, texte, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 4, cv2.LINE_AA)
            cv2.putText(vue, texte, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
        if exploitable:
            self._tracer_plan_du_bras(vue)
        ok, jpeg = cv2.imencode(".jpg", vue, [cv2.IMWRITE_JPEG_QUALITY, 80])
        with self._verrou:
            self._image, self._jpeg = image, jpeg.tobytes()
            self.objets = objets
            maintenant = time.monotonic()
            self._historique = [e for e in self._historique if maintenant - e[0] < 1.0] + [(maintenant, objets)]
            self.numero += 1

    def _tracer_plan_du_bras(self, vue) -> None:
        """Ligne au sol où le bras peut saisir (zm = 0), graduée tous les 100 mm."""
        precedent = None
        for ym in range(50, 651, 50):
            p = self.calib.vers_image(ym, 0, 0)
            if p and precedent:
                cv2.line(vue, precedent, p, (255, 160, 0), 2, cv2.LINE_AA)
            if p and ym % 100 == 0:
                cv2.circle(vue, p, 4, (255, 160, 0), -1)
                cv2.putText(vue, str(ym), (p[0] + 6, p[1] + 4), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 160, 0), 1, cv2.LINE_AA)
            precedent = p

    def jpeg(self) -> tuple[int, bytes | None]:
        with self._verrou:
            return self.numero, self._jpeg

    def position_stable(self, n: int) -> tuple[float, float]:
        """Médiane de l'objet n sur la dernière seconde ; refuse un objet qui bouge."""
        with self._verrou:
            actuel = next((o for o in self.objets if o["n"] == n), None)
            passe = [liste for _, liste in self._historique if liste]
        if not actuel:
            raise ErreurVision("Cet objet n'est plus visible.")

        def ecart(o):
            return np.hypot(o["ym"] - actuel["ym"], o["zm"] - actuel["zm"])

        # Dans chaque image de la dernière seconde, l'objet le plus proche doit être au même endroit
        proches = [min(liste, key=ecart) for liste in passe]
        if len(proches) < 5 or max(map(ecart, proches)) > 10:
            raise ErreurVision("Position de l'objet instable : attendez qu'il soit immobile et bien éclairé.")
        ym, zm = np.median([(o["ym"], o["zm"]) for o in proches], axis=0)
        return float(ym), float(zm)

    # ------------------------------------------------------------- étalonnage
    def _lire_mire(self):
        with self._verrou:
            image = self._image
        if image is None or not self.active:
            raise ErreurVision("Démarrez d'abord la caméra.")
        coins, ids, _, _ = cv2.aruco.CharucoDetector(mire(self.carre)).detectBoard(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY))
        if ids is None or len(ids) < 8:
            raise ErreurVision("Mire non détectée : montrez-la en entier, nette et sans reflet.")
        return coins, ids

    def ajouter_vue(self) -> int:
        coins, ids = self._lire_mire()
        centre = coins.reshape(-1, 2).mean(axis=0)
        forme = np.append(centre, coins.reshape(-1, 2).std(axis=0))
        for c, _ in self.vues:
            p = c.reshape(-1, 2)
            if np.abs(forme - np.append(p.mean(axis=0), p.std(axis=0))).max() < 12:
                raise ErreurVision("Vue trop proche d'une précédente : déplacez ou inclinez davantage la mire.")
        self.vues.append((coins, ids))
        return len(self.vues)

    def calibrer_optique(self) -> float:
        nouvelle = Calibration()
        erreur = nouvelle.calibrer_optique(self.vues, self.taille, self.carre)
        self.calib, self.vues = nouvelle, []
        nouvelle.enregistrer(self.fichier)
        return erreur

    def calibrer_pose(self, distance: float, decalage: float) -> float:
        coins, ids = self._lire_mire()
        if self.calib.taille != self.taille:
            raise ErreurVision("La résolution de la caméra a changé : refaites la calibration optique.")
        erreur = self.calib.calibrer_pose(coins, ids, self.carre, distance, decalage)
        self.calib.enregistrer(self.fichier)
        return erreur

    def etat(self) -> dict:
        c = self.calib
        return {"type": "camera", "active": self.active, "erreur": self.erreur, "vues": len(self.vues), "vues_min": VUES_MIN,
                "optique": c.optique, "erreur_optique": round(c.erreur, 2) if c.erreur is not None else None,
                "prete": c.prete, "couleur": self.couleur, "hauteur": self.hauteur_objet,
                "resolution_ok": not self.taille or not c.taille or c.taille == self.taille,
                "taille": self.taille, "objets": self.objets}
