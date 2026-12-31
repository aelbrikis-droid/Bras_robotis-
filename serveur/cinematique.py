"""Cinématique du bras : même modèle et mêmes limites que simulateur_3d.html.

Repère du bras, origine O sur l'axe d'épaule (mm) :
  xm = vertical (vers le haut), ym = horizontal (vers l'avant), zm = latéral (vers la droite).
Le bras est plan : il ne se déplace que dans le plan zm = 0.
Angles en degrés : t1 = Bras 1 (depuis la verticale), t4 = manivelle (depuis l'horizontale),
t3 = poignet. phi = orientation de la pince (0 = vers le haut, 90 = horizontale, 180 = vers le bas).
"""
from __future__ import annotations

from dataclasses import dataclass
from math import acos, atan2, ceil, cos, degrees, hypot, pi, radians, sin

LIMITE_PARALLELOGRAMME = 68.0
TOLERANCE = 0.15
PINCE_MIN, PINCE_MAX = 10.0, 26.0  # demi-ouverture de la pince (mm)


class CibleImpossible(Exception):
    """La pose ou le trajet demandé n'est pas réalisable ; le message est affiché à l'utilisateur."""


def borner(v: float, bas: float, haut: float) -> float:
    return max(bas, min(haut, v))


@dataclass(frozen=True)
class Bras:
    L1: float = 185.0
    L2: float = 265.0
    L3: float = 65.0
    a: float = 55.0
    h0: float = 56.0
    sur_rover: bool = False
    dAv: float = 175.0
    hRover: float = 113.0
    t1_max: float = 75.0
    t4_min: float = -75.0
    t3_max: float = 120.0
    t1_min: float = 0.0  # calculés à partir des fins de course
    t4_max: float = 0.0

    @staticmethod
    def creer(**valeurs) -> "Bras":
        bornes = {"L1": (80, 500), "L2": (80, 500), "L3": (0, 250), "a": (25, 140), "h0": (35, 180),
                  "dAv": (40, 400), "hRover": (0, 400)}
        propres = {}
        for cle, (bas, haut) in bornes.items():
            if valeurs.get(cle) is not None:
                v = float(valeurs[cle])
                if not bas <= v <= haut:
                    raise CibleImpossible(f"Paramètre {cle} = {v:g} mm hors de [{bas}, {haut}].")
                propres[cle] = v
        base = Bras(sur_rover=bool(valeurs.get("sur_rover", False)), **propres)
        return Bras(**{**base.__dict__, "t1_min": _butee_fc1(base), "t4_max": _butee_fc2(base)})

    @property
    def depart(self) -> tuple[float, float, float, float]:
        return (max(10.0, self.t1_min + 3), min(-22.0, self.t4_max - 3), -22.0 if self.L3 else 0.0, 18.0)   # sans pince (L3 = 0), θ3 n'existe pas


def _galets(b: Bras) -> tuple[float, float]:
    """Distance des galets FC1 et FC2 à l'axe des moteurs ; sans pince, c'est le prototype (plan de perçage de la plaque)."""
    return (-30.1, -29.4) if b.L3 > 0 else (-30.0, -borner(b.a - 3.9, 30, 66.1))


def _jeu_fc1(t1: float, b: Bras) -> float:
    r = 2.3 - 0.6
    dx, dy = _galets(b)[0], 33.6 - b.h0   # capteur posé sur la plaque : hauteur fixe
    ang = pi / 2 - t1
    lx, ly = dx * cos(ang) + dy * sin(ang), -dx * sin(ang) + dy * cos(ang)
    return hypot(lx, ly - borner(ly, 0, 30)) - (7.5 + r)   # patte de Bras 1 : 15 mm de large, 30 mm entre centres


def _jeu_fc2(t4: float, b: Bras) -> float:
    r = 2.3 - 0.6
    dx, dy = _galets(b)[1], 33.6 - b.h0
    ang = t4 + pi
    lx, ly = dx * cos(ang) + dy * sin(ang), -dx * sin(ang) + dy * cos(ang)
    return hypot(lx - borner(lx, 0, b.a), ly) - (7.5 + r)   # barres de 15 mm de large


def _contact(jeu, b: Bras, depart: float, fin: float) -> float | None:
    """Premier contact en partant de la zone libre ; None si le capteur est hors d'atteinte."""
    pas = 0.5 if fin > depart else -0.5
    for i in range(round((fin - depart) / pas) + 1):
        touche = depart + i * pas
        if jeu(radians(touche), b) > 0:
            continue
        libre = touche - pas
        for _ in range(20):
            m = (libre + touche) / 2
            libre, touche = (libre, m) if jeu(radians(m), b) <= 0 else (m, touche)
        return libre
    return None


def _butee_fc1(b: Bras) -> float:
    r = _contact(_jeu_fc1, b, 30, -60)
    return -35.0 if r is None else r


def _butee_fc2(b: Bras) -> float:
    r = _contact(_jeu_fc2, b, -30, 60)
    return 60.0 if r is None else r


def mgd(t1: float, t4: float, t3: float, b: Bras) -> dict:
    """Modèle direct : positions (xm, ym) de A (coude), B (poignet), M (pince) et phi en degrés."""
    r1, r4, r3 = radians(t1), radians(t4), radians(t3)
    ax, ay = b.L1 * cos(r1), b.L1 * sin(r1)
    bx, by = ax + b.L2 * sin(r4), ay + b.L2 * cos(r4)
    return {"A": (ax, ay), "B": (bx, by),
            "M": (bx + b.L3 * sin(r4 - r3), by + b.L3 * cos(r4 - r3)), "phi": 90.0 - t4 + t3}


def mgi(xm: float, ym: float, phi: float, b: Bras) -> tuple[float, float, float]:
    """Modèle inverse, coude en haut. Renvoie (t1, t4, t3) en degrés."""
    p = radians(phi)
    xb, yb = xm - b.L3 * cos(p), ym - b.L3 * sin(p)
    r = hypot(xb, yb)
    if r < 1e-6 or not abs(b.L1 - b.L2) - 1e-6 <= r <= b.L1 + b.L2 + 1e-6:
        raise CibleImpossible(f"Point hors de portée du bras (distance {r:.0f} mm, maximum {b.L1 + b.L2:.0f} mm).")
    c = borner((r * r + b.L1 ** 2 - b.L2 ** 2) / (2 * b.L1 * r), -1, 1)
    t1 = atan2(yb, xb) - acos(c)
    t4 = atan2(xb - b.L1 * cos(t1), yb - b.L1 * sin(t1))
    if not b.L3:
        return degrees(t1), degrees(t4), 0.0
    t3 = p + t4 - pi / 2
    return degrees(t1), degrees(t4), degrees(atan2(sin(t3), cos(t3)))


def verifier(t1: float, t4: float, t3: float, b: Bras) -> str | None:
    """Renvoie None si la pose est sûre, sinon la raison du refus."""
    if t1 < b.t1_min - TOLERANCE:
        return f"butée FC1 (θ₁ = {t1:.1f}°)"
    if t4 > b.t4_max + TOLERANCE:
        return f"butée FC2 (θ₄ = {t4:.1f}°)"
    if abs(t1 + t4) > LIMITE_PARALLELOGRAMME + 1e-6:
        return f"limite du parallélogramme (|θ₁+θ₄| = {abs(t1 + t4):.0f}° > 68°)"
    pts = mgd(t1, t4, t3, b)
    (ax, ay), (bx, by), (mx, my) = pts["A"], pts["B"], pts["M"]
    x_chassis = -b.h0
    if t1 > b.t1_max + TOLERANCE or ax < x_chassis + 15:
        return "collision avec la base"
    y_boite = (max(75.5, b.dAv) if b.sur_rover else 75.5) + 6.0
    x_boite = x_chassis + 4.0

    def distance(px: float, py: float) -> float:
        return hypot(max(0.0, px - x_boite), max(0.0, py - y_boite))

    n = max(8, ceil(hypot(bx - ax, by - ay) / 18))
    for i in range(1, n + 1):
        u = i / n
        if distance(ax + u * (bx - ax), ay + u * (by - ay)) < (24.0 if u > 0.85 and b.L3 else 9.5):
            return "collision du bras avec le châssis"
    n = max(4, ceil(hypot(mx - bx, my - by) / 16)) if b.L3 else 0
    for i in range(1, n + 1):
        u = i / n
        if distance(bx + u * (mx - bx), by + u * (my - by)) < 18.0:
            return "collision de la pince avec le châssis"
    if not b.sur_rover and (bx < x_chassis + 14 or mx < x_chassis + 14):
        return "collision avec la table"
    if b.sur_rover and (b.hRover + b.h0 + bx < 14 or b.hRover + b.h0 + mx < 8):
        return "collision avec le sol"
    if t4 < b.t4_min - TOLERANCE:
        return "butée du parallélogramme"
    if abs(t3) > b.t3_max + TOLERANCE:
        return "limite du poignet θ₃"
    return None


def resoudre(xm: float, ym: float, phi: float, b: Bras) -> tuple[float, float, float]:
    """MGI + contrôle des limites ; lève CibleImpossible si la pose n'est pas sûre."""
    q = mgi(xm, ym, phi, b)
    raison = verifier(*q, b)
    if raison:
        raise CibleImpossible(f"Point ({xm:.0f}, {ym:.0f}) refusé : {raison}.")
    return q
