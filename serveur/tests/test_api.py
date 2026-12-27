import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from serveur import vision
from serveur.main import creer_app

WS = "ws://127.0.0.1:8000/ws"
ORIGINE = {"origin": "http://127.0.0.1:8000"}


@pytest.fixture
def client(tmp_path):
    with TestClient(creer_app(vision.Camera(tmp_path / "c.json")), base_url="http://127.0.0.1:8000") as c:
        yield c


def attendre(ws, condition, delai=12):
    fin = time.monotonic() + delai
    while time.monotonic() < fin:
        m = ws.receive_json()
        if condition(m):
            return m
    raise AssertionError("message attendu non reçu")


def test_site(client):
    assert "E-GUARD" in client.get("/").text
    for chemin in ("/modules.html", "/simulateur_3d.html", "/photos/logo.png", "/bras_solidworks_mesh.js", "/api/camera/mire", "/api/camera/mire.png"):
        assert client.get(chemin).status_code == 200, chemin
    for chemin in ("/serveur/main.py", "/.git/config", "/photos/..%2f.git/config", "/photos/%2e%2e/serveur/main.py", "/js/../.gitignore", "/README.md"):
        assert client.get(chemin).status_code == 404, chemin
    assert client.get("/", headers={"host": "pirate.example"}).status_code == 400


def test_origine_etrangere_refusee(client):
    for entetes in ({"origin": "https://pirate.example"}, {}):
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect(WS, headers=entetes) as ws:
                ws.receive_json()


def test_deplacement(client):
    with client.websocket_connect(WS, headers=ORIGINE) as ws:
        ws.send_json({"type": "aller", "xm": -16, "ym": 330, "phi": 90, "vitesse": 100})
        attendre(ws, lambda m: m["type"] == "etat" and m["mouvement"])
        fin = attendre(ws, lambda m: m["type"] == "etat" and not m["mouvement"] and abs(m["ym"] - 330) < 0.5 and abs(m["xm"] + 16) < 0.5)
        assert fin["reel"] is False


@pytest.mark.parametrize("message,extrait", [
    ({"type": "aller", "xm": 0, "ym": 900}, "hors de portée"),
    ({"type": "aller", "xm": "a", "ym": 1}, "invalide"),
    ({"type": "aller", "ym": 1}, "manquante"),
    ({"type": "trajet", "points": []}, "1 à 100"),
    ({"type": "saisir", "xm": -16, "ym": 330, "zm": 50}, "50 mm vers la droite"),
    ({"type": "saisir", "objet": 1}, "caméra est arrêtée"),
    ({"type": "connecter", "port": "COM_ABSENT"}, "introuvable"),
    ({"type": "calib_optique"}, "au moins"),
    ({"type": "configurer", "L1": 5}, "L1"),
    ({"type": "nimporte"}, "inconnue"),
    ([1], "inconnue"),
])
def test_erreurs_claires(client, message, extrait):
    with client.websocket_connect(WS, headers=ORIGINE) as ws:
        ws.send_json(message)
        assert extrait in attendre(ws, lambda m: m["type"] == "erreur")["texte"]


def test_depart_du_client_arrete_le_bras(client):
    moteur = client.app.state.central.moteur
    with client.websocket_connect(WS, headers=ORIGINE) as ws:
        ws.send_json({"type": "aller", "xm": -16, "ym": 330, "phi": 90, "vitesse": 10})
        attendre(ws, lambda m: m["type"] == "etat" and m["mouvement"])
    time.sleep(0.3)
    assert not moteur.en_mouvement
