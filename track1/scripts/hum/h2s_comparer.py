# Banc hum2song contre le moteur local (melody.ts). Mode d'emploi : passation sur le ticket #13.
# Mêmes requêtes pour les deux moteurs : 10 s du mélange de chaque aperçu, même instant, même déformation (sur la courbe,
# aucun son produit). hum2song : classé ici. Moteur local : index et requêtes écrits en JSON pour matchHum (melody.ts).
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, sys.argv[1])
import h2s
import os
if os.environ.get("H2S_MIX"):
    h2s.INDEX = D_MIX = __import__("pathlib").Path(sys.argv[2]) / "index-mix.npz"
    h2s.build_index("mix")
D = Path(sys.argv[2])
ids, _, _, meta = h2s.load_index()
pool = [int(i) for i in dict.fromkeys(ids)]
local = {tid: np.array([np.nan if v is None else v for v in json.loads((D / "local" / f"{tid}.json").read_text())]) for tid in pool}
json.dump({"version": 1, "tracks": [{"trackId": t, "title": meta[t]["title"], "artist": meta[t]["artist"],
           "contours": [[None if np.isnan(v) else float(v) for v in local[t]]]} for t in pool]}, open(D / "index-local.json", "w"))

def deform(c, fs, p):
    """c : courbe à fs secondes par trame ; p : paramètres tirés une fois par requête (communs aux deux moteurs)."""
    if p is None: return c
    n = max(int(len(c) * p["stretch"]), 2)
    out = c[np.round(np.linspace(0, len(c) - 1, n)).astype(int)].astype(np.float64)
    v = ~np.isnan(out)
    t = np.arange(n) * fs
    out[v] += (t / t[-1] * p["drift"])[v] + np.interp(t, p["noise_t"], p["noise"])[v]
    med = np.nanmedian(out) if v.any() else 0
    out = med + (out - med) * p["interval"]
    for g in p["gaps"]:
        out[(t >= g) & (t < g + 0.2)] = np.nan
    return out

modes = {"brut": None, "deforme": True}
res = {m: {"h2s": [], "queries": []} for m in modes}
rng = np.random.default_rng(20261128)
for tid in pool:
    c20 = h2s.contour_of(np.load(h2s.TRACKS / f"{tid}.npz")["mix"])
    starts = [s for s in range(0, max(len(c20) - 500, 1), 50) if np.mean(~np.isnan(c20[s:s + 500])) >= 0.4]
    if not starts: continue
    s = int(rng.choice(starts)) * 0.02
    p = {"stretch": float(np.exp(rng.uniform(np.log(0.8), np.log(1.25)))), "drift": rng.uniform(-1, 1),
         "interval": rng.uniform(0.8, 1.2), "noise_t": np.arange(0, 13, 0.04), "noise": rng.normal(0, 0.3, 325),
         "gaps": [g for g in np.arange(0, 13, 0.2) if rng.random() < 0.25]}
    q20 = c20[int(s / 0.02): int(s / 0.02) + 500]
    q40 = local[tid][int(s / 0.04): int(s / 0.04) + 250]
    for m, on in modes.items():
        pp = p if on else None
        r = [x["trackId"] for x in h2s.rank_contour(deform(q20, 0.02, pp).astype(np.float32), top=3)]
        res[m]["h2s"].append(r.index(tid) + 1 if tid in r else 99)
        res[m]["queries"].append({"trackId": tid, "hum": [None if np.isnan(v) else float(v) for v in deform(q40, 0.04, pp)]})
for m in modes:
    json.dump(res[m]["queries"], open(D / f"requetes-{m}.json", "w"))
    r = np.array(res[m]["h2s"])
    print(f"hum2song {m:8s} : {len(r)} requêtes, top 1 {np.sum(r == 1)} ({100*np.mean(r == 1):.0f} %), top 3 {np.sum(r <= 3)} ({100*np.mean(r <= 3):.0f} %)")
