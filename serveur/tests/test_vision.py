"""Chaîne complète sur une caméra virtuelle dont la position exacte est connue."""
import cv2
import numpy as np
import pytest

from serveur import vision

L, H = 1280, 720
K = np.array([[950.0, 0, 640], [0, 950, 360], [0, 0, 1]])
CARRE = 30.0


def rendre_mire(rvec, t):
    """Image de la mire vue depuis la pose donnée (repère mire -> caméra)."""
    px = 8
    motif = vision.mire(CARRE).generateImage((int(7 * CARRE * px), int(5 * CARRE * px)), marginSize=0, borderBits=1)
    R = cv2.Rodrigues(np.array(rvec, float))[0]
    M = K @ np.column_stack([R[:, 0], R[:, 1], np.array(t, float)]) @ np.diag([1 / px, 1 / px, 1])
    gris = cv2.warpPerspective(motif, M, (L, H), flags=cv2.INTER_AREA, borderValue=235)
    return cv2.cvtColor(gris, cv2.COLOR_GRAY2BGR)


@pytest.fixture(scope="module")
def camera(tmp_path_factory):
    cam = vision.Camera(tmp_path_factory.mktemp("c") / "calib.json")
    cam.active = True
    for r, t in [((0, 0, 0), (-105, -75, 420)), ((.35, 0, 0), (-160, -90, 460)), ((-.35, 0, .1), (-50, -60, 450)),
                 ((0, .4, 0), (-100, -110, 470)), ((0, -.4, 0), (-130, -40, 480)), ((.3, .3, .2), (-60, -90, 520)),
                 ((-.3, .3, -.2), (-150, -30, 500)), ((.25, -.35, .3), (-80, -120, 560)), ((.5, .1, -.3), (-140, -60, 480)),
                 ((-.45, -.2, .25), (-70, -20, 540))]:
        cam.traiter(rendre_mire(r, t))
        cam.ajouter_vue()
    assert cam.calibrer_optique() < 1.0
    return cam


# Caméra devant et au-dessus du plan, inclinée ; mire à 250 mm de l'axe, décalée de 20 mm à droite
POSE_R, POSE_T = (0.75, 0.05, 0.02), (-110, -60, 620)
DISTANCE, DECALAGE = 250.0, 20.0


def vers_image(ym, zm, h):
    b = np.array([zm - DECALAGE + 105, DISTANCE + 150 - ym, -h], float)
    c = K @ (cv2.Rodrigues(np.array(POSE_R, float))[0] @ b + POSE_T)
    return c[:2] / c[2]


def image_objet(ym, zm, couleur=(0, 130, 255)):
    """Cylindre Ø30 × 80 debout, projeté exactement."""
    a = np.linspace(0, 2 * np.pi, 40)
    pts = [vers_image(ym + 15 * np.cos(x), zm + 15 * np.sin(x), h) for h in (0, 80) for x in a]
    image = np.full((H, L, 3), 225, np.uint8)
    cv2.fillConvexPoly(image, cv2.convexHull(np.array(pts, np.float32)).astype(np.int32), couleur, cv2.LINE_AA)
    return image


def test_position_retrouvee(camera):
    assert camera.calib.K[0, 0] == pytest.approx(950, rel=0.02)
    camera.traiter(rendre_mire(POSE_R, POSE_T))
    assert camera.calibrer_pose(DISTANCE, DECALAGE) < 1.0
    for ym, zm in [(330, 0), (280, 60), (380, -50)]:
        camera._historique.clear()
        u, v = vers_image(ym, zm, 0)
        assert camera.calib.vers_plan(u, v, 0) == pytest.approx((ym, zm), abs=2)
        assert camera.calib.vers_image(ym, zm, 0) == pytest.approx((u, v), abs=3)
        for _ in range(6):
            camera.traiter(image_objet(ym, zm))
        assert len(camera.objets) == 1
        assert camera.position_stable(1) == pytest.approx((ym, zm), abs=5)


def test_rechargement(camera):
    autre = vision.Camera(camera.fichier)
    assert autre.calib.prete and autre.calib.vers_plan(600, 400, 0) == pytest.approx(camera.calib.vers_plan(600, 400, 0))


def test_objet_mobile_refuse(camera):
    for ym in range(300, 345, 6):
        camera.traiter(image_objet(ym, 0))
    with pytest.raises(vision.ErreurVision, match="instable"):
        camera.position_stable(1)


@pytest.mark.parametrize("nom,bgr", [("rouge", (30, 30, 210)), ("vert", (60, 170, 50)), ("bleu", (200, 90, 20)), ("jaune", (20, 220, 235))])
def test_couleurs(nom, bgr):
    image = np.full((240, 320, 3), 220, np.uint8)
    cv2.circle(image, (100, 120), 25, bgr, -1)
    assert [n for n in vision.COULEURS if vision.detecter(image, n)] == [nom]
