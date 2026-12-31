"""Le serveur et la page doivent donner exactement les mêmes angles et les mêmes refus."""
import json
import random
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from serveur.cinematique import Bras, CibleImpossible, mgd, mgi, resoudre, verifier

HTML = Path(__file__).resolve().parents[2] / "simulateur_3d.html"


def test_aller_retour():
    b = Bras.creer()
    for t1, t4, t3 in [(10, -22, -22), (30, -40, 10), (0, 0, 0), (45, 10, -60)]:
        p = mgd(t1, t4, t3, b)
        assert mgi(*p["M"], p["phi"], b) == pytest.approx((t1, t4, t3), abs=1e-6)


def test_hors_portee():
    with pytest.raises(CibleImpossible, match="hors de portée"):
        resoudre(0, 900, 90, Bras.creer())


@pytest.mark.skipif(not shutil.which("node"), reason="Node.js absent")
@pytest.mark.parametrize("dims", [{}, {"L1": 210, "L2": 240, "L3": 80, "a": 60, "h0": 70},
                                  {"L1": 250, "L2": 230, "L3": 0, "a": 70, "h0": 46},
                                  {"L3": 0, "a": 70, "h0": 36}, {"L1": 250, "L2": 230, "L3": 0, "a": 50, "h0": 46}, {"h0": 120}])
def test_identique_a_la_page(dims, tmp_path):
    source = HTML.read_text(encoding="utf-8")

    def fonction(nom):
        return re.search(r"^function " + nom + r"\(.*?^}", source, re.S | re.M).group(0)

    hasard = random.Random(1)
    poses = [[hasard.uniform(-40, 85), hasard.uniform(-85, 35), hasard.uniform(-125, 125)] for _ in range(3000)]
    b = {r: Bras.creer(sur_rover=r, **dims) for r in (False, True)}
    js = "\n".join([
        "const deg=r=>r*180/Math.PI, rad=d=>d*Math.PI/180, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));",
        "const document={getElementById:()=>null};",
        *re.findall(r"^const (?:DEMI_BARRE|PATTE) = .*?;", source, re.M),
        f"const state={{params:Object.assign({{L1:185,L2:265,L3:65,a:55,h0:56,t1Max:75,t4Min:-75,t3Max:120}},{json.dumps(dims)})}};",
        *(fonction(n) for n in ("mgd3DDL", "mgi3DDL", "galetsFC", "clearanceBras1TabToFC1", "clearanceBielleIToFC2",
                                "updatePhysicalStopAngles", "checkPosePhysicalConstraints")),
        "updatePhysicalStopAngles(); const p=state.params;",
        f"const poses={json.dumps(poses)};",
        "console.log(JSON.stringify({t1Min:p.t1Min,t4Max:p.t4Max,r:poses.map(q=>{const [a,b,c]=q.map(rad);const m=mgd3DDL(a,b,c,p);"
        "return [m.M.x,m.M.y,checkPosePhysicalConstraints(a,b,c,p,175,113,false).ok,checkPosePhysicalConstraints(a,b,c,p,175,113,true).ok]})}));"])
    fichier = tmp_path / "c.js"
    fichier.write_text(js, encoding="utf-8")
    d = json.loads(subprocess.run(["node", str(fichier)], capture_output=True, text=True, check=True).stdout)
    assert d["t1Min"] == pytest.approx(b[False].t1_min, abs=1e-3)
    assert d["t4Max"] == pytest.approx(b[False].t4_max, abs=1e-3)
    for q, (x, y, banc, rover) in zip(poses, d["r"]):
        assert mgd(*q, b[False])["M"] == pytest.approx((x, y), abs=1e-6)
        assert (verifier(*q, b[False]) is None) == banc, q
        assert (verifier(*q, b[True]) is None) == rover, q
