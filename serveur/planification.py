"""Construction des trajets : listes d'échantillons (t1, t4, t3, pince) espacés de DT secondes."""
from __future__ import annotations

from dataclasses import dataclass, field
from math import ceil, cos, hypot, radians, sin, sqrt

from .cinematique import (PINCE_MAX, PINCE_MIN, Bras, CibleImpossible, borner, mgd, resoudre, verifier)

DT = 0.02
# Vitesses et accélérations maximales : t1, t4, t3 (°/s) et pince (mm/s)
VITESSE_MAX = (60.0, 60.0, 90.0, 40.0)
ACCEL_MAX = (150.0, 150.0, 300.0, 200.0)
# Une cible latérale au-delà de cette tolérance n'est pas saisissable : le bras est plan
TOLERANCE_LATERALE = 8.0
Q = tuple[float, float, float, float]


@dataclass
class Etape:
    nom: str
    points: list[Q] = field(default_factory=list)


def _profil(u: float) -> float:
    """Loi quintique : départ et arrivée à vitesse et accélération nulles."""
    return u * u * u * (10 + u * (-15 + 6 * u))


def _nombre(duree: float) -> int:
    return max(1, ceil(duree / DT))


def articulaire(q0: Q, q1: Q, b: Bras, facteur: float = 1.0) -> list[Q]:
    """Mouvement synchronisé des axes ; chaque position intermédiaire est contrôlée."""
    duree = 0.0
    for d, v, a in zip((abs(y - x) for x, y in zip(q0, q1)), VITESSE_MAX, ACCEL_MAX):
        duree = max(duree, 1.875 * d / (v * facteur), sqrt(5.7735 * d / a) / facteur)
    n = _nombre(duree)
    trajet = []
    for i in range(1, n + 1):
        s = _profil(i / n)
        q = tuple(x + (y - x) * s for x, y in zip(q0, q1))
        raison = verifier(*q[:3], b)
        if raison:
            raise CibleImpossible(f"Trajet direct impossible : {raison}.")
        trajet.append(q)
    return trajet


def lineaire(q0: Q, xm: float, ym: float, phi: float, pince: float, b: Bras,
             vitesse: float = 120.0, facteur: float = 1.0) -> list[Q]:
    """Ligne droite de la pince. vitesse en mm/s, ralentie si un axe dépasserait sa limite."""
    depart = mgd(*q0[:3], b)
    (x0, y0), phi0 = depart["M"], depart["phi"]

    def pose(s: float) -> Q:
        t = resoudre(x0 + (xm - x0) * s, y0 + (ym - y0) * s, phi0 + (phi - phi0) * s, b)
        return (*t, q0[3] + (pince - q0[3]) * s)

    longueur = hypot(xm - x0, ym - y0)
    duree = max(1.875 * longueur / (vitesse * facteur), 1.875 * abs(phi - phi0) / (VITESSE_MAX[2] * facteur), DT)
    for _ in range(4):
        n = _nombre(duree)
        # Contrôle au moins tous les 3 mm, même si le mouvement est rapide
        for i in range(1, ceil(longueur / 3) + 1):
            pose(i / ceil(longueur / 3))
        trajet = [pose(_profil(i / n)) for i in range(1, n + 1)]
        exces, prec = 1.0, q0
        for q in trajet:
            for x, y, v in zip(prec, q, VITESSE_MAX):
                exces = max(exces, abs(y - x) / DT / (v * facteur))
            prec = q
        if exces <= 1.02:
            return trajet
        duree *= exces * 1.02
    return trajet


def orientations(q0: Q, b: Bras) -> list[float]:
    """Orientations à essayer quand l'utilisateur laisse φ automatique : la plus proche d'abord."""
    actuel = mgd(*q0[:3], b)["phi"]
    if not b.L3:   # sans pince, l'orientation ne se choisit pas
        return [actuel]
    return [actuel] + sorted(range(0, 181, 10), key=lambda p: abs(p - 90) + 0.3 * abs(p - actuel))


def aller(q0: Q, xm: float, ym: float, phi: float | None, pince: float, b: Bras, facteur: float = 1.0) -> list[Q]:
    """Rejoint un point par le chemin sûr le plus simple : direct, en ligne droite, puis par la pose nominale."""
    erreur: CibleImpossible | None = None
    for angle in ([phi] if phi is not None else orientations(q0, b)):
        try:
            but: Q = (*resoudre(xm, ym, angle, b), pince)
        except CibleImpossible as e:
            erreur = erreur or e
            continue
        relais: Q = (*b.depart[:3], q0[3])
        for essai in (lambda: articulaire(q0, but, b, facteur),
                      lambda: lineaire(q0, xm, ym, angle, pince, b, facteur=facteur),
                      lambda: articulaire(q0, relais, b, facteur) + articulaire(relais, but, b, facteur)):
            try:
                return essai()
            except CibleImpossible as e:
                erreur = e
    raise erreur or CibleImpossible("Aucun trajet trouvé.")


def _pause(q: Q, secondes: float) -> list[Q]:
    return [q] * _nombre(secondes) if secondes > 0 else []


def trajectoire(q0: Q, points: list[dict], mode: str, vitesse: float, b: Bras, facteur: float = 1.0) -> list[Etape]:
    """Enchaîne les points d'un trajet utilisateur. mode : 'lineaire' ou 'articulaire'."""
    if not points:
        raise CibleImpossible("Le trajet ne contient aucun point.")
    etapes, q = [], q0
    for i, p in enumerate(points, 1):
        pince = borner(float(p.get("pince", q[3])), PINCE_MIN, PINCE_MAX)
        phi = p.get("phi")
        try:
            if mode == "lineaire" and i > 1:  # le premier point est rejoint librement
                angle = float(phi) if phi is not None else mgd(*q[:3], b)["phi"]
                pts = lineaire(q, p["xm"], p["ym"], angle, pince, b, vitesse, facteur)
            else:
                pts = aller(q, p["xm"], p["ym"], phi, pince, b, facteur)
        except CibleImpossible as e:
            raise CibleImpossible(f"Point n° {i} : {e}") from e
        q = pts[-1]
        etapes.append(Etape(f"Point {i}/{len(points)}", pts + _pause(q, borner(float(p.get("pause", 0)), 0, 30))))
    return etapes


def controler_lateral(zm: float) -> None:
    if abs(zm) > TOLERANCE_LATERALE:
        cote = "droite" if zm > 0 else "gauche"
        raise CibleImpossible(f"L'objet est décalé de {abs(zm):.0f} mm vers la {cote}. Le bras ne pivote pas : "
                              f"déplacez le rover (ou l'objet) de {abs(zm):.0f} mm pour l'aligner, puis recommencez.")


def saisir(q0: Q, xm: float, ym: float, zm: float, diametre: float, b: Bras,
           depot: tuple[float, float] | None = None, facteur: float = 1.0) -> list[Etape]:
    """Approche, saisie et levée d'un objet, puis dépôt éventuel."""
    if not b.L3:
        raise CibleImpossible("Ce bras n'a pas de pince : il peut viser l'objet, pas le saisir.")
    controler_lateral(zm)
    if not 2 * PINCE_MIN <= diametre <= 2 * PINCE_MAX - 6:
        raise CibleImpossible(f"Diamètre de {diametre:.0f} mm non saisissable : la pince accepte de "
                              f"{2 * PINCE_MIN:.0f} à {2 * PINCE_MAX - 6:.0f} mm.")
    # Léger serrage ; l'effort est limité par le couple réglé dans l'AX-12A
    serrage = max(PINCE_MIN, diametre / 2 - 0.5)
    ouvert: Q = (*q0[:3], PINCE_MAX)
    erreur = None
    for phi in (90, 105, 120, 135, 150, 165, 180, 75, 60):
        try:
            ux, uy = cos(radians(phi)), sin(radians(phi))
            etapes = [Etape("Ouverture de la pince", articulaire(q0, ouvert, b, facteur))]
            q = ouvert

            def ajouter(nom: str, pts: list[Q]) -> None:
                nonlocal q
                etapes.append(Etape(nom, pts))
                q = pts[-1]

            ajouter("Approche", aller(q, xm - 60 * ux, ym - 60 * uy, phi, PINCE_MAX, b, facteur))
            ajouter("Descente vers l'objet", lineaire(q, xm, ym, phi, PINCE_MAX, b, 70, facteur))
            ferme: Q = (*q[:3], serrage)
            ajouter("Fermeture de la pince", articulaire(q, ferme, b, 0.6 * facteur) + _pause(ferme, 0.4))
            ajouter("Levée", _lever(q, xm, ym, phi, serrage, b, facteur))
            if depot:
                dx, dy = depot
                ajouter("Transport", aller(q, dx + 50, dy, phi, serrage, b, facteur))
                ajouter("Dépôt", lineaire(q, dx, dy, phi, serrage, b, 60, facteur))
                libre: Q = (*q[:3], PINCE_MAX)
                ajouter("Ouverture de la pince", articulaire(q, libre, b, facteur) + _pause(libre, 0.3))
                ajouter("Retrait", lineaire(q, dx - 60 * ux, dy - 60 * uy, phi, PINCE_MAX, b, 90, facteur))
            return etapes
        except CibleImpossible as e:
            erreur = erreur or e
    raise CibleImpossible(f"Objet non saisissable à cette position. {erreur}")


def _lever(q: Q, xm: float, ym: float, phi: float, pince: float, b: Bras, facteur: float) -> list[Q]:
    for h in (80, 50, 30):
        try:
            return lineaire(q, xm + h, ym, phi, pince, b, 80, facteur)
        except CibleImpossible as e:
            erreur = e
    raise erreur
