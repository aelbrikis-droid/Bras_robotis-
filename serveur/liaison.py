"""Liaison avec la carte Arduino (USB série) et bras virtuel quand aucune carte n'est branchée.

Protocole texte, 115200 bauds, une commande par ligne :
  PC -> Arduino : MOVE T1=.. T4=.. T3=.. G=..   |  STOP  |  HOME T1=.. T4=..
  Arduino -> PC : T1:.. T4:.. R:0/1 F:0..3   (environ 25 fois par seconde ; T3 et G s'il y a une pince)
                  HOMED  |  ERR message  |  INFO message
  R = 1 quand la prise d'origine est faite ; F = fins de course (1 : FC1, 2 : FC2).
"""
from __future__ import annotations

import re
import threading
import time
from collections import deque
from typing import Callable

import serial
from serial.tools import list_ports

DEBIT = 115200
_CHAMP = re.compile(r"\b(T1|T4|T3|G|R|F):([-+]?\d+(?:\.\d+)?)")


def lister_ports() -> list[dict]:
    return [{"port": p.device, "nom": p.description or p.device} for p in sorted(list_ports.comports())]


class BrasVirtuel:
    """Suit la consigne comme le ferait le bras réel, avec un léger retard."""

    def __init__(self, q):
        self.q = tuple(q)

    def suivre(self, consigne, dt: float):
        k = 1 - 2.718281828 ** (-dt / 0.06)
        self.q = tuple(x + (y - x) * k for x, y in zip(self.q, consigne))
        return self.q


class LiaisonArduino:
    def __init__(self, port: str, journal: Callable[[str, str], None], ouvrir=serial.Serial):
        self.port = port
        self.journal = journal
        self.mesure: tuple[float, float, float, float] | None = None
        self.reference = False
        self.fins_de_course = 0
        self.dernier_retour = 0.0
        self.origine_terminee = threading.Event()
        self.erreur: str | None = None
        self.messages: deque[str] = deque(maxlen=20)
        self._serie = ouvrir(port, DEBIT, timeout=0.2, write_timeout=0.3)
        self._actif = True
        self._fil = threading.Thread(target=self._lire, daemon=True)
        self._fil.start()

    @property
    def age(self) -> float:
        return time.monotonic() - self.dernier_retour if self.dernier_retour else float("inf")

    def envoyer(self, ligne: str) -> None:
        try:
            self._serie.write((ligne + "\n").encode("ascii"))
        except (serial.SerialException, OSError) as e:
            self.erreur = f"Envoi impossible : {e}"

    def consigne(self, q) -> None:
        self.envoyer("MOVE T1=%.2f T4=%.2f T3=%.2f G=%.1f" % tuple(q))

    def fermer(self) -> None:
        self._actif = False
        try:
            self._serie.close()
        except (serial.SerialException, OSError):
            pass

    def _lire(self) -> None:
        tampon = b""
        while self._actif:
            try:
                tampon += self._serie.read(max(1, self._serie.in_waiting))
            except (serial.SerialException, OSError, TypeError, AttributeError) as e:
                if self._actif:
                    self.erreur = f"Carte débranchée ({e})"
                return
            *lignes, tampon = tampon.split(b"\n")
            tampon = tampon[-200:]
            for brute in lignes:
                self.traiter(brute.decode("ascii", "replace").strip())

    def traiter(self, ligne: str) -> None:
        champs = {k: float(v) for k, v in _CHAMP.findall(ligne)}
        if {"T1", "T4"} <= champs.keys():
            self.mesure = (champs["T1"], champs["T4"], champs.get("T3", 0.0), champs.get("G", 18.0))
            self.reference = champs.get("R", 0) == 1
            self.fins_de_course = int(champs.get("F", 0))
            self.dernier_retour = time.monotonic()
        elif ligne == "HOMED":
            self.reference = True
            self.origine_terminee.set()
            self.journal("rx", "Homing terminé")
        elif ligne:
            self.journal("err" if ligne.startswith("ERR") else "rx", ligne[:160])
