# Banc hum2song contre le moteur local (melody.ts). Mode d'emploi : passation sur le ticket #13.
# Contours du moteur local (track1/scripts/hum/rmvpe.py, RMVPE sur le mélange, trames de 40 ms) pour les aperçus déjà téléchargés.
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import rmvpe
H2S = Path(sys.argv[2]); OUT = Path(sys.argv[3]); OUT.mkdir(exist_ok=True)
def work(tid):
    f = OUT / f"{tid}.json"
    if f.exists(): return tid
    audio, sr = rmvpe._load(str(H2S / "apercus" / f"{tid}.mp3"))
    f.write_text(json.dumps(rmvpe.contour(audio, sr)))
    return tid
if __name__ == "__main__":
    ids = [t["trackId"] for t in json.loads((H2S / "titres.json").read_text()) if (H2S / "pistes" / f"{t['trackId']}.npz").exists()]
    with ProcessPoolExecutor(8) as p:
        for k, _ in enumerate(p.map(work, ids), 1):
            if k % 20 == 0: print(k, flush=True)
    print("fini", len(ids))
