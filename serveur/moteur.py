"""Moteur temps réel : avance le trajet en cours 50 fois par seconde et alimente la carte ou le bras virtuel."""
from __future__ import annotations

import threading
import time
from typing import Callable

from . import planification as plan
from .cinematique import PINCE_MAX, PINCE_MIN, Bras, CibleImpossible, borner, mgd, resoudre, verifier
from .liaison import BrasVirtuel, LiaisonArduino

DT = plan.DT
AGE_MAX = 0.5          # s sans télémétrie avant arrêt (la carte en envoie 25 par seconde)
ECART_MAX = 20.0       # ° entre consigne et mesure
DUREE_ECART = 0.8      # s


class Moteur:
    def __init__(self, journal: Callable[[str, str], None] = lambda genre, texte: None):
        self.journal = journal
        self.bras = Bras.creer()
        self.q: plan.Q = self.bras.depart           # consigne courante
        self.virtuel = BrasVirtuel(self.q)
        self.liaison: LiaisonArduino | None = None
        self.arret_urgence = False
        self.etapes: list[plan.Etape] = []
        self.i_etape = self.i_point = 0
        self.boucle = False
        self.direct: plan.Q | None = None           # cible du pilotage en direct
        self._v = [0.0] * 4
        self._tic = 0
        self._debut_ecart: float | None = None
        self._a_confirmer = 0
        self._debut_origine = 0.0
        self.origine_en_cours = False
        self._verrou = threading.RLock()

    # ------------------------------------------------------------------ état
    @property
    def reel(self) -> bool:
        return self.liaison is not None

    @property
    def reference(self) -> bool:
        return self.liaison.reference if self.liaison else True

    @property
    def mesure(self) -> plan.Q:
        if self.liaison:
            return self.liaison.mesure or self.q
        return self.virtuel.q

    @property
    def en_mouvement(self) -> bool:
        return bool(self.etapes) or self.direct is not None or self.origine_en_cours

    def etat(self) -> dict:
        m = mgd(*self.mesure[:3], self.bras)
        total = sum(len(e.points) for e in self.etapes)
        fait = sum(len(e.points) for e in self.etapes[:self.i_etape]) + self.i_point
        age = self.liaison.age if self.liaison else 0.0
        if self.liaison:
            fc = self.liaison.fins_de_course
        else:
            fc = (self.mesure[0] <= self.bras.t1_min + 0.3) | ((self.mesure[1] >= self.bras.t4_max - 0.3) << 1)
        return {
            "type": "etat",
            "mesure": [round(v, 2) for v in self.mesure], "consigne": [round(v, 2) for v in self.q],
            "xm": round(m["M"][0], 1), "ym": round(m["M"][1], 1), "phi": round(m["phi"], 1),
            "reel": self.reel, "port": self.liaison.port if self.liaison else None,
            "reference": self.reference, "origine": self.origine_en_cours,
            "urgence": self.arret_urgence, "mouvement": self.en_mouvement,
            "etape": "Prise d'origine" if self.origine_en_cours else (self.etapes[self.i_etape].nom if self.etapes else None),
            "progression": round(fait / total, 3) if total else None,
            "fc": int(fc), "age": round(age, 2) if age < 1e6 else None,
        }

    def _autoriser(self) -> None:
        if self.arret_urgence:
            raise CibleImpossible("Arrêt d'urgence actif : levez-le avant de commander le bras.")
        if self.origine_en_cours:
            raise CibleImpossible("Prise d'origine en cours.")
        if not self.reference:
            raise CibleImpossible("Faites d'abord le homing (prise d'origine) : la carte ne connaît pas encore la position du bras.")

    # -------------------------------------------------------------- commandes
    def configurer(self, bras: Bras) -> None:
        with self._verrou:
            if bras == self.bras:
                return
            if self.en_mouvement:
                raise CibleImpossible("Arrêtez le bras avant de changer ses dimensions.")
            self.bras = bras
            if verifier(*self.q[:3], bras) and not self.reel:
                self.q = bras.depart
                self.virtuel = BrasVirtuel(self.q)

    def planifier(self, construire: Callable[[plan.Q, Bras], list[plan.Etape]], boucle: bool = False) -> None:
        """Calcule un trajet depuis la position actuelle puis le lance. Le bras s'arrête pendant le calcul."""
        with self._verrou:
            self._autoriser()
            self._vider()
            depart, bras = self.q, self.bras
        etapes = construire(depart, bras)
        with self._verrou:
            self._autoriser()
            if self.q != depart or self.bras != bras or self.etapes:
                raise CibleImpossible("Une autre commande a été reçue pendant le calcul du trajet.")
            self.etapes = [e for e in etapes if e.points]
            self.i_etape = self.i_point = 0
            self.boucle = boucle

    def aller(self, xm, ym, phi, pince, facteur) -> None:
        self.planifier(lambda q, b: [plan.Etape("Déplacement", plan.aller(q, xm, ym, phi, q[3] if pince is None else pince, b, facteur))])

    def articulations(self, t1, t4, t3, pince, facteur) -> None:
        def construire(q, b):
            raison = verifier(t1, t4, t3, b)
            if raison:
                raise CibleImpossible(f"Pose refusée : {raison}.")
            return [plan.Etape("Déplacement", plan.articulaire(q, (t1, t4, t3, pince), b, facteur))]
        self.planifier(construire)

    def piloter_direct(self, but: plan.Q) -> None:
        """Pilotage en direct : le bras suit la cible en continu, à vitesse limitée."""
        with self._verrou:
            self._autoriser()
            raison = verifier(*but[:3], self.bras)
            if raison:
                raise CibleImpossible(f"Pose refusée : {raison}.")
            if self.etapes:
                self._vider()
            self.direct = (*but[:3], borner(but[3], PINCE_MIN, PINCE_MAX))

    def prendre_origine(self) -> None:
        with self._verrou:
            if self.arret_urgence:
                raise CibleImpossible("Arrêt d'urgence actif : levez-le avant de commander le bras.")
            b = self.bras
            self._vider()
            if self.liaison:
                self.liaison.origine_terminee.clear()
                self.liaison.envoyer(f"HOME T1={b.t1_min:.2f} T4={b.t4_max:.2f}")
                self.origine_en_cours, self._debut_origine = True, time.monotonic()
                return
        self.planifier(lambda q, bras: [plan.Etape("Prise d'origine", plan.articulaire(q, (bras.t1_min, bras.t4_max, 0.0, q[3]), bras, 0.6))])

    def arreter(self, raison: str | None = None) -> None:
        with self._verrou:
            actif = self.en_mouvement
            self._vider()
            self.origine_en_cours = False
            if self.liaison:
                self.liaison.envoyer("STOP")
                if self.liaison.mesure and self.liaison.reference:
                    self.q = self.liaison.mesure
        if raison and actif:
            self.journal("err", raison)

    def urgence(self, active: bool) -> None:
        self.arret_urgence = active
        if active:
            self.arreter()
        self.journal("err" if active else "rx", "ARRÊT D'URGENCE" if active else "Arrêt d'urgence levé")

    def connecter(self, port: str, fabrique=LiaisonArduino) -> None:
        self.deconnecter()
        with self._verrou:
            self.liaison = fabrique(port, self.journal)
        self.journal("rx", f"Carte ouverte sur {port}")

    def deconnecter(self) -> None:
        with self._verrou:
            if not self.liaison:
                return
            self.arreter()
            self.liaison.fermer()
            if self.liaison.mesure and self.liaison.reference and not verifier(*self.liaison.mesure[:3], self.bras):
                self.q = self.liaison.mesure
            self.liaison = None
            self.virtuel = BrasVirtuel(self.q)
        self.journal("rx", "Carte déconnectée : retour au bras virtuel")

    def _vider(self) -> None:
        self.etapes, self.direct, self.boucle = [], None, False
        self.i_etape = self.i_point = 0
        self._v = [0.0] * 4

    # ------------------------------------------------------------ boucle 50 Hz
    def tic(self) -> None:
        with self._verrou:
            self._tic += 1
            if self.liaison and self.liaison.erreur:
                self.journal("err", self.liaison.erreur)
                self.deconnecter()
            if self.origine_en_cours:
                self._suivre_origine()
                return
            if self.liaison and not self.etapes and not self.direct and self.liaison.mesure and self._tic % 25 == 0 \
                    and max(abs(x - y) for x, y in zip(self.q[:3], self.liaison.mesure[:3])) > 3:
                # À l'arrêt, la mesure fait foi : le prochain trajet partira de la position réelle
                self.q = self.liaison.mesure
            if not self.arret_urgence:
                if self.etapes:
                    self._avancer_trajet()
                elif self.direct:
                    self._avancer_direct()
            if self.liaison:
                self._alimenter_carte()
            else:
                self.virtuel.suivre(self.q, DT)

    def _avancer_trajet(self) -> None:
        etape = self.etapes[self.i_etape]
        self.q = etape.points[self.i_point]
        self.i_point += 1
        if self.i_point < len(etape.points):
            return
        self.i_etape, self.i_point = self.i_etape + 1, 0
        if self.i_etape < len(self.etapes):
            return
        if self.boucle:
            # Le retour au premier point a été contrôlé avec le reste du trajet : on saute l'étape de mise en place
            self.i_etape = 1
            return
        self._vider()
        self.journal("rx", "Mouvement terminé")

    def _avancer_direct(self) -> None:
        suivant, arrive = [], True
        for i, (x, but) in enumerate(zip(self.q, self.direct)):
            ecart = but - x
            vmax, amax = plan.VITESSE_MAX[i], plan.ACCEL_MAX[i]
            v = borner(ecart * 6, -vmax, vmax)
            self._v[i] += borner(v - self._v[i], -amax * DT, amax * DT)
            if abs(ecart) < 0.05 and abs(self._v[i]) < 1:
                suivant.append(but)
                self._v[i] = 0.0
            else:
                suivant.append(x + self._v[i] * DT)
                arrive = False
        raison = verifier(*suivant[:3], self.bras)
        if raison:
            self._vider()
            self.journal("err", f"Pilotage en direct bloqué : {raison}")
            return
        self.q = tuple(suivant)
        if arrive:
            self.direct = None

    def _alimenter_carte(self) -> None:
        carte = self.liaison
        if self.arret_urgence:
            return
        if not carte.reference:
            if self.en_mouvement:
                self.arreter("La carte a perdu sa position : mouvement arrêté, refaites le homing")
            return
        if self.en_mouvement:
            if carte.age > AGE_MAX:
                self.arreter("La carte ne répond plus : mouvement arrêté")
                return
            ecart = max(abs(x - y) for x, y in zip(self.q[:3], carte.mesure[:3]))
            if ecart < ECART_MAX:
                self._debut_ecart = None
            elif self._debut_ecart is None:
                self._debut_ecart = time.monotonic()
            elif time.monotonic() - self._debut_ecart > DUREE_ECART:
                self._debut_ecart = None
                self.arreter(f"Le bras ne suit pas la consigne (écart {ecart:.0f}°) : mouvement arrêté")
                return
            if self._tic % 2 == 0:
                carte.consigne(self.q)
            self._a_confirmer = 10
        elif self._a_confirmer:
            # Quelques répétitions de la position finale, au cas où une ligne serait perdue
            self._a_confirmer -= 1
            if self._tic % 2 == 0:
                carte.consigne(self.q)

    def _suivre_origine(self) -> None:
        if self.liaison and self.liaison.origine_terminee.is_set():
            self.origine_en_cours = False
            self.q = (self.bras.t1_min, self.bras.t4_max, self.liaison.mesure[2] if self.liaison.mesure else 0.0,
                      self.liaison.mesure[3] if self.liaison.mesure else 18.0)
        elif time.monotonic() - self._debut_origine > 40:
            self.arreter("Prise d'origine sans réponse : vérifiez les fins de course")
