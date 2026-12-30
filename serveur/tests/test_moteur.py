import re
import threading
import time

import pytest

from serveur import planification as plan
from serveur.cinematique import Bras, CibleImpossible, mgd, verifier
from serveur.liaison import LiaisonArduino
from serveur.moteur import Moteur


def derouler(m, maxi=20000):
    trace = []
    while m.en_mouvement and len(trace) < maxi:
        m.tic()
        trace.append(m.q)
    return trace


def controler_dynamique(trace, bras):
    for a, b in zip(trace, trace[1:]):
        for x, y, v in zip(a, b, plan.VITESSE_MAX):
            assert abs(y - x) / plan.DT <= v * 1.1
        assert verifier(*b[:3], bras) is None


def test_aller_par_coordonnees():
    m = Moteur()
    m.aller(-16, 330, 90, 20, 1.0)
    controler_dynamique(derouler(m), m.bras)
    p = mgd(*m.q[:3], m.bras)
    assert p["M"] == pytest.approx((-16, 330), abs=0.01) and p["phi"] == pytest.approx(90, abs=0.01)
    for _ in range(50):
        m.tic()
    assert m.mesure == pytest.approx(m.q, abs=0.05)


def test_ligne_droite():
    b = Bras.creer()
    q0 = plan.aller(b.depart, 40, 300, 90, 18, b)[-1]
    trajet = plan.lineaire(q0, 40, 400, 90, 18, b)
    assert all(abs(mgd(*q[:3], b)["M"][0] - 40) < 0.05 for q in trajet)
    controler_dynamique([q0, *trajet], b)


def test_trajet_en_boucle_puis_arret():
    m = Moteur()
    pts = [{"xm": x, "ym": y, "phi": 90, "pince": 18, "pause": 0} for x, y in ((60, 320), (120, 320), (120, 380))]
    m.planifier(lambda q, b: plan.trajectoire(q, pts + pts[:1], "lineaire", 150, b), boucle=True)
    trace = [m.tic() or m.q for _ in range(3000)]
    assert m.en_mouvement
    controler_dynamique(trace, m.bras)
    m.arreter()
    assert not m.en_mouvement


def test_saisie_et_depot():
    m = Moteur()
    m.planifier(lambda q, b: plan.saisir(q, -16, 330, 3, 30, b, depot=(-16, 390)))
    noms = [e.nom for e in m.etapes]
    assert noms[:5] == ["Ouverture de la pince", "Approche", "Descente vers l'objet", "Fermeture de la pince", "Levée"]
    controler_dynamique(derouler(m), m.bras)
    assert m.q[3] == 26


def test_objet_decale_refuse():
    with pytest.raises(CibleImpossible, match="40 mm vers la gauche"):
        plan.saisir(Bras.creer().depart, -16, 330, -40, 30, Bras.creer())


PROTOTYPE = {"L1": 250, "L2": 230, "L3": 0, "a": 70, "h0": 56}


def test_prototype_sans_pince():
    m = Moteur()
    m.configurer(Bras.creer(sur_rover=False, **PROTOTYPE))
    m.aller(150, 300, None, 18, 1.0)
    controler_dynamique(derouler(m), m.bras)
    assert mgd(*m.q[:3], m.bras)["B"] == pytest.approx((150, 300), abs=0.01) and m.q[2] == 0
    with pytest.raises(CibleImpossible):
        m.aller(400, 450, None, 18, 1.0)
    with pytest.raises(CibleImpossible, match="pas de pince"):
        plan.saisir(m.q, -16, 330, 3, 30, m.bras)


def test_urgence():
    m = Moteur()
    m.aller(-16, 330, 90, 18, 1.0)
    for _ in range(10):
        m.tic()
    m.urgence(True)
    fige = m.q
    for _ in range(20):
        m.tic()
    assert m.q == fige
    with pytest.raises(CibleImpossible, match="urgence"):
        m.aller(0, 330, 90, 18, 1.0)
    m.urgence(False)
    m.aller(0, 330, 90, 18, 1.0)


def test_direct():
    m = Moteur()
    m.piloter_direct((20, -30, -10, 22))
    controler_dynamique(derouler(m), m.bras)
    assert m.q == pytest.approx((20, -30, -10, 22), abs=0.1)
    with pytest.raises(CibleImpossible):
        m.piloter_direct((75, 10, 0, 18))


class CarteFactice:
    """Imite le programme Arduino : HOME obligatoire, suivi de la consigne, télémétrie 25 Hz."""

    def __init__(self, *_, **__):
        self.q, self.cible, self.ref, self.recu = [40.0, -40.0, 0.0, 18.0], None, 0, []
        self.muette = self.bloquee = self.fermee = False
        self.pince = True
        self.fc = 0
        self.sortie, self.verrou = b"", threading.Lock()
        threading.Thread(target=self._vivre, daemon=True).start()

    in_waiting = property(lambda self: len(self.sortie))

    def _vivre(self):
        while not self.fermee:
            time.sleep(0.04)
            if self.cible and not self.bloquee:
                self.q = [x + (y - x) * 0.5 for x, y in zip(self.q, self.cible)]
            if not self.muette:
                with self.verrou:
                    self.sortie += (("T1:%.2f T4:%.2f T3:%.1f G:%.1f R:%d F:%d\n" % (*self.q, self.ref, self.fc)) if self.pince
                                    else ("T1:%.2f T4:%.2f R:%d F:%d\n" % (*self.q[:2], self.ref, self.fc))).encode()

    def read(self, n):
        time.sleep(0.005)
        with self.verrou:
            r, self.sortie = self.sortie[:n], self.sortie[n:]
        return r

    def write(self, donnees):
        ligne = donnees.decode().strip()
        self.recu.append(ligne)
        v = [float(x) for x in re.findall(r"=([-\d.]+)", ligne)]
        if ligne.startswith("HOME"):
            self.q, self.cible, self.ref = [*v, 0.0, 18.0], None, 1
            with self.verrou:
                self.sortie += b"HOMED\n"
        elif ligne.startswith("MOVE"):
            assert any(l.startswith("HOME") for l in self.recu), "consigne avant le homing"
            if self.ref:
                self.cible = v
            else:   # position perdue : le programme Arduino refuse la consigne
                with self.verrou:
                    self.sortie += b"ERR faire HOME avant MOVE\n"
        elif ligne == "STOP":
            self.cible = None

    def close(self):
        self.fermee = True


def temps_reel(m, condition, delai=8.0):
    fin = time.monotonic() + delai
    while time.monotonic() < fin:
        m.tic()
        if condition():
            return True
        time.sleep(plan.DT * 0.9)
    return False


@pytest.fixture
def carte():
    journal = []
    m = Moteur(lambda g, t: journal.append(t))
    f = CarteFactice()
    m.connecter("COM_TEST", lambda port, j: LiaisonArduino(port, j, ouvrir=lambda *a, **k: f))
    assert temps_reel(m, lambda: m.liaison.mesure)
    yield m, f, journal
    m.deconnecter()


def test_carte_origine_puis_mouvement(carte):
    m, f, _ = carte
    with pytest.raises(CibleImpossible, match="prise d'origine"):
        m.aller(-16, 330, 90, 18, 1.0)
    m.prendre_origine()
    assert temps_reel(m, lambda: not m.origine_en_cours)
    m.aller(-16, 330, 90, 18, 1.0)
    assert temps_reel(m, lambda: not m.en_mouvement)
    assert temps_reel(m, lambda: max(abs(a - b) for a, b in zip(m.mesure, m.q)) < 0.3, 2)
    assert mgd(*m.mesure[:3], m.bras)["M"] == pytest.approx((-16, 330), abs=2)


def test_carte_du_prototype(carte):
    """Télémétrie sans T3 ni G, capteurs remontés, position perdue en route."""
    m, f, journal = carte
    f.pince = False
    m.configurer(Bras.creer(sur_rover=False, **PROTOTYPE))
    m.prendre_origine()
    assert temps_reel(m, lambda: not m.origine_en_cours and m.liaison.reference)
    f.fc = 1
    assert temps_reel(m, lambda: m.etat()["fc"] == 1, 2)
    f.fc = 0
    m.aller(150, 300, None, 18, 0.3)
    assert temps_reel(m, lambda: m.en_mouvement and m.mesure[0] > m.bras.t1_min + 2, 3)
    f.ref = 0
    assert temps_reel(m, lambda: not m.en_mouvement, 2)
    assert any("perdu sa position" in t for t in journal)
    envoyees = len(f.recu)
    temps_reel(m, lambda: False, 0.5)
    assert not any(l.startswith("MOVE") for l in f.recu[envoyees:])


def test_carte_muette_arrete_le_bras(carte):
    m, f, journal = carte
    m.prendre_origine()
    assert temps_reel(m, lambda: not m.origine_en_cours)
    m.aller(-16, 330, 90, 18, 0.3)
    f.muette = True
    assert temps_reel(m, lambda: not m.en_mouvement, 3)
    assert f.recu[-1] == "STOP" and any("ne répond plus" in t for t in journal)


def test_bras_bloque_arrete_le_mouvement(carte):
    m, f, journal = carte
    m.prendre_origine()
    assert temps_reel(m, lambda: not m.origine_en_cours)
    f.bloquee = True
    m.aller(-16, 330, 90, 18, 1.0)
    assert temps_reel(m, lambda: any("ne suit pas" in t for t in journal), 4)
