"""Serveur FastAPI : sert le site, relie la page au bras par WebSocket et diffuse la caméra.

Lancement :  python -m serveur.main      puis ouvrir http://127.0.0.1:8000
"""
from __future__ import annotations

import argparse
import asyncio
import math
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path

import serial
import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse, Response, StreamingResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import planification as plan
from . import vision
from .cinematique import PINCE_MAX, PINCE_MIN, Bras, CibleImpossible, borner
from .liaison import lister_ports
from .moteur import DT, Moteur

RACINE = Path(__file__).resolve().parent.parent
PAGES = {"index.html", "modules.html", "simulateur_3d.html", "configuration.html", "aide.html", "apropos.html", "rover_solidworks_mesh.js", "bras_solidworks_mesh.js"}
DOSSIERS = {"css": {".css"}, "js": {".js"}, "photos": {".png", ".jpg", ".jpeg", ".svg"}}
# Seules ces pages peuvent commander le bras depuis un navigateur
ORIGINES = {"http://127.0.0.1:8000", "http://localhost:8000", "https://aelbrikis-droid.github.io"}


def nombre(m: dict, cle: str, defaut: float | None = None, bas: float = -2000, haut: float = 2000) -> float:
    v = m.get(cle, defaut)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise CibleImpossible(f"Valeur manquante ou invalide : {cle}.")
    if not bas <= v <= haut:
        raise CibleImpossible(f"Valeur hors limites : {cle} = {v:g}.")
    return float(v)


def optionnel(m: dict, cle: str, bas: float = -2000, haut: float = 2000) -> float | None:
    return None if m.get(cle) is None else nombre(m, cle, bas=bas, haut=haut)


class Central:
    """État partagé entre les pages connectées."""

    def __init__(self, camera: vision.Camera | None = None):
        self.clients: set[WebSocket] = set()
        self.journaux: deque[dict] = deque(maxlen=200)
        self.moteur = Moteur(self.journal)
        self.camera = camera or vision.Camera()
        self.commande = asyncio.Lock()

    def journal(self, genre: str, texte: str) -> None:
        self.journaux.append({"type": "journal", "genre": genre, "texte": texte, "heure": time.strftime("%H:%M:%S")})

    async def diffuser(self, message: dict) -> None:
        for client in list(self.clients):
            try:
                await asyncio.wait_for(client.send_json(message), 0.5)
            except Exception:  # client parti ou bloqué : il sera retiré, les autres continuent
                self.clients.discard(client)

    async def boucle_moteur(self) -> None:
        prochain = time.perf_counter()
        while True:
            try:
                self.moteur.tic()
            except Exception as e:
                self.moteur.arreter(f"Erreur interne, bras arrêté : {e}")
            prochain += DT
            attente = prochain - time.perf_counter()
            if attente < -0.2:
                prochain = time.perf_counter()
            await asyncio.sleep(max(0, attente))

    async def boucle_diffusion(self) -> None:
        tour = 0
        while True:
            await asyncio.sleep(0.04)
            tour += 1
            while self.journaux:
                await self.diffuser(self.journaux.popleft())
            if self.clients:
                await self.diffuser(self.moteur.etat())
                if tour % 5 == 0:
                    await self.diffuser(self.camera.etat())

    # -------------------------------------------------------------- commandes
    async def traiter(self, m: dict) -> dict | None:
        genre, moteur, cam = m.get("type"), self.moteur, self.camera
        # Les arrêts passent toujours, même pendant un calcul de trajet
        if genre == "stop":
            moteur.arreter("Mouvement arrêté")
            return None
        if genre == "urgence":
            moteur.urgence(bool(m.get("active")))
            return None
        async with self.commande:
            facteur = nombre(m, "vitesse", 60, 5, 100) / 100
            if genre == "configurer":
                moteur.configurer(Bras.creer(**{k: m.get(k) for k in ("L1", "L2", "L3", "a", "h0", "sur_rover", "dAv", "hRover")}))
            elif genre == "aller":
                await asyncio.to_thread(moteur.aller, nombre(m, "xm"), nombre(m, "ym"), optionnel(m, "phi", 0, 180),
                                        optionnel(m, "pince", PINCE_MIN, PINCE_MAX), facteur)
            elif genre == "articulations":
                q = [nombre(m, k, bas=-180, haut=180) for k in ("t1", "t4", "t3")] + [nombre(m, "pince", 18, PINCE_MIN, PINCE_MAX)]
                if m.get("direct"):
                    moteur.piloter_direct(tuple(q))
                else:
                    await asyncio.to_thread(moteur.articulations, *q, facteur)
            elif genre == "trajet":
                points, mode = self._points(m), "articulaire" if m.get("mode") == "articulaire" else "lineaire"
                v, boucle = nombre(m, "vitesse_ligne", 120, 10, 400), bool(m.get("boucle"))
                if boucle and len(points) < 2:
                    raise CibleImpossible("Une boucle demande au moins deux points.")
                parcours = points + points[:1] if boucle else points
                await asyncio.to_thread(moteur.planifier, lambda q, b: plan.trajectoire(q, parcours, mode, v, b, facteur), boucle)
            elif genre == "origine":
                await asyncio.to_thread(moteur.prendre_origine)
            elif genre == "saisir":
                await self._saisir(m, facteur)
            elif genre == "ports":
                return {"type": "ports", "ports": await asyncio.to_thread(lister_ports)}
            elif genre == "connecter":
                port = str(m.get("port", ""))
                if port not in {p["port"] for p in await asyncio.to_thread(lister_ports)}:
                    raise CibleImpossible(f"Port {port or '(vide)'} introuvable. Branchez la carte puis actualisez la liste.")
                try:
                    await asyncio.to_thread(moteur.connecter, port)
                except (serial.SerialException, OSError) as e:
                    raise CibleImpossible(f"Impossible d'ouvrir {port} : fermez le moniteur série de l'Arduino IDE. ({e})")
            elif genre == "deconnecter":
                await asyncio.to_thread(moteur.deconnecter)
            elif genre == "camera_demarrer":
                await asyncio.to_thread(cam.demarrer, int(nombre(m, "index", 0, 0, 10)))
            elif genre == "camera_arreter":
                await asyncio.to_thread(cam.arreter)
            elif genre == "camera_regler":
                if m.get("couleur") in vision.COULEURS:
                    cam.couleur = m["couleur"]
                if m.get("hauteur") is not None:
                    cam.hauteur_objet = nombre(m, "hauteur", bas=5, haut=300)
                if m.get("carre") is not None and nombre(m, "carre", bas=5, haut=100) != cam.carre:
                    cam.carre, cam.vues = float(m["carre"]), []
            elif genre == "calib_vue":
                n = await asyncio.to_thread(cam.ajouter_vue)
                return {"type": "info", "texte": f"Vue {n} enregistrée ({vision.VUES_MIN} minimum, 12 conseillées)."}
            elif genre == "calib_optique":
                e = await asyncio.to_thread(cam.calibrer_optique)
                return {"type": "info", "texte": f"Optique calibrée : erreur moyenne {e:.2f} px."}
            elif genre == "calib_pose":
                e = await asyncio.to_thread(cam.calibrer_pose, nombre(m, "distance", bas=-500, haut=1500), nombre(m, "decalage", 0, -500, 500))
                return {"type": "info", "texte": f"Caméra positionnée par rapport au bras (erreur {e:.2f} px)."}
            elif genre == "camera_point":
                if not cam.calib.prete or cam.calib.taille != cam.taille:
                    raise CibleImpossible("La caméra n'est pas calibrée.")
                ym, zm = cam.calib.vers_plan(nombre(m, "u", bas=0, haut=10000), nombre(m, "v", bas=0, haut=10000), cam.hauteur_objet / 2)
                return {"type": "point", "ym": round(ym, 1), "zm": round(zm, 1), "xm": round(self._xm(cam.hauteur_objet / 2, m), 1)}
            else:
                raise CibleImpossible("Commande inconnue.")
        return None

    @staticmethod
    def _points(m: dict) -> list[dict]:
        points = m.get("points")
        if not isinstance(points, list) or not 1 <= len(points) <= 100 or not all(isinstance(p, dict) for p in points):
            raise CibleImpossible("Le trajet doit contenir de 1 à 100 points.")
        return [{"xm": nombre(p, "xm"), "ym": nombre(p, "ym"), "phi": optionnel(p, "phi", 0, 180),
                 "pince": nombre(p, "pince", 18, PINCE_MIN, PINCE_MAX), "pause": nombre(p, "pause", 0, 0, 30)} for p in points]

    def _xm(self, hauteur: float, m: dict) -> float:
        """Hauteur au-dessus du plan de travail -> xm. Sans précision, le plan est celui où repose la base ou le rover."""
        b = self.moteur.bras
        return hauteur + nombre(m, "plan", 0, -500, 500) - b.h0 - (b.hRover if b.sur_rover else 0)

    async def _saisir(self, m: dict, facteur: float) -> None:
        if m.get("objet") is not None:
            if not self.camera.active:
                raise CibleImpossible("La caméra est arrêtée.")
            ym, zm = self.camera.position_stable(int(nombre(m, "objet", bas=1, haut=99)))
            xm = self._xm(self.camera.hauteur_objet / 2, m)
        else:
            xm, ym, zm = nombre(m, "xm"), nombre(m, "ym"), nombre(m, "zm", 0)
        depot = None
        if m.get("depot"):
            depot = (nombre(m["depot"], "xm"), nombre(m["depot"], "ym"))
        diametre = nombre(m, "diametre", 30, 5, 100)
        await asyncio.to_thread(self.moteur.planifier, lambda q, b: plan.saisir(q, xm, ym, zm, diametre, b, depot, facteur))
        self.journal("tx", f"Saisie en xm={xm:.0f}, ym={ym:.0f} mm")


def creer_app(camera: vision.Camera | None = None, origines: set[str] = ORIGINES) -> FastAPI:
    central = Central(camera)

    @asynccontextmanager
    async def vie(app: FastAPI):
        taches = [asyncio.create_task(central.boucle_moteur()), asyncio.create_task(central.boucle_diffusion())]
        yield
        for t in taches:
            t.cancel()
        central.moteur.deconnecter()
        central.camera.arreter()

    app = FastAPI(title="E-GUARD", lifespan=vie, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.state.central = central

    @app.websocket("/ws")
    async def ws(client: WebSocket):
        if client.headers.get("origin") not in origines:
            await client.close(code=4403)
            return
        await client.accept()
        central.clients.add(client)
        try:
            while True:
                message = await client.receive_json()
                try:
                    reponse = await central.traiter(message if isinstance(message, dict) else {})
                except (CibleImpossible, vision.ErreurVision) as e:
                    reponse = {"type": "erreur", "texte": str(e), "pour": message.get("type") if isinstance(message, dict) else None}
                if reponse:
                    await client.send_json(reponse)
        except (WebSocketDisconnect, ValueError, RuntimeError):
            pass
        finally:
            central.clients.discard(client)
            if not central.clients:
                # Plus personne aux commandes : le bras ne continue pas seul
                central.moteur.arreter("Page fermée : mouvement arrêté")

    @app.get("/api/camera/flux")
    async def flux():
        async def images():
            dernier = -1
            while central.camera.active:
                n, jpeg = central.camera.jpeg()
                if jpeg and n != dernier:
                    dernier = n
                    yield b"--image\r\nContent-Type: image/jpeg\r\n\r\n" + jpeg + b"\r\n"
                await asyncio.sleep(0.05)
        if not central.camera.active:
            raise HTTPException(503, "Caméra arrêtée")
        return StreamingResponse(images(), media_type="multipart/x-mixed-replace; boundary=image")

    @app.get("/api/camera/mire.png")
    def mire_png():
        return Response(vision.image_mire(), media_type="image/png")

    @app.get("/api/camera/mire", response_class=HTMLResponse)
    def mire_page():
        l, h = vision.COLONNES * vision.CARRE, vision.LIGNES * vision.CARRE
        return f"""<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Mire E-GUARD</title>
<style>@page{{size:A4 landscape;margin:10mm}}body{{margin:0;font:12pt Arial;text-align:center}}
img{{width:{l:g}mm;height:{h:g}mm;display:block;margin:6mm auto 4mm}}@media print{{button{{display:none}}}}</style>
<img src="mire.png" alt="Mire ChArUco"><p><b>↑ avant &nbsp;·&nbsp; ce bord-ci côté bras ↓</b></p>
<p>Imprimer à 100 % (taille réelle), puis mesurer un carré : {vision.CARRE:g} mm attendus. Coller sur un support plat.</p>
<button onclick="print()">Imprimer</button></html>"""

    @app.get("/{chemin:path}")
    def site(chemin: str):
        chemin = chemin or "index.html"
        parties = chemin.split("/")
        permis = chemin in PAGES or (parties[0] in DOSSIERS and Path(chemin).suffix.lower() in DOSSIERS[parties[0]])
        fichier = (RACINE / chemin).resolve()
        if not permis or not fichier.is_relative_to(RACINE) or fichier.relative_to(RACINE).parts[0] != parties[0] or not fichier.is_file():
            raise HTTPException(404)
        return FileResponse(fichier, headers={"Cache-Control": "no-cache"})

    return app


def main() -> None:
    a = argparse.ArgumentParser(description="Serveur du bras E-GUARD")
    a.add_argument("--port", type=int, default=8000)
    port = a.parse_args().port
    origines = ORIGINES | {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
    print(f"\n  E-GUARD prêt : ouvrez http://127.0.0.1:{port}  (Ctrl + C pour arrêter)\n")
    # Écoute uniquement sur cet ordinateur : le bras n'est pas commandable depuis le réseau
    uvicorn.run(creer_app(origines=origines), host="127.0.0.1", port=port, log_level="warning", timeout_graceful_shutdown=2)


if __name__ == "__main__":
    main()
