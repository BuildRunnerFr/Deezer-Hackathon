# Banc hum2song contre le moteur local (melody.ts). Mode d'emploi : passation sur le ticket #13.
# Vrais fredonnements (fichier=trackId …) : hum2song (index voix et index mélange) et courbe RMVPE de la requête au format
# du moteur local (rmvpe.py, 40 ms), écrite dans <D>/vrais.json pour vrais.mjs.
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, sys.argv[1])
import h2s, rmvpe
D = Path(sys.argv[2])
cases = [(a.rsplit("=", 1)[0], int(a.rsplit("=", 1)[1])) for a in sys.argv[3:]]
out = []
for idx_name, idx_path in (("voix", h2s.INDEX), ("mix", D / "index-mix.npz")):
    h2s.INDEX, h2s._index = idx_path, None
    for k, (f, tid) in enumerate(cases):
        c = h2s.contour_of(h2s.f0_track(h2s.decode(f, h2s.RATE)))
        res = h2s.rank_contour(c, top=200)
        ids = [r["trackId"] for r in res]
        rank = ids.index(tid) + 1 if tid in ids else None
        if idx_name == "voix":
            audio, sr = rmvpe._load(f)
            out.append({"file": f, "trackId": tid, "rmvpe": rmvpe.contour(audio, sr), "h2s": {}})
        out[k]["h2s"][idx_name] = {"rank": rank, "top3": [(r["artist"], r["title"], r["score"]) for r in res[:3]]}
json.dump(out, open(D / "vrais.json", "w"), ensure_ascii=False)
