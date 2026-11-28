"""Contours mélodiques par RMVPE (modèle préentraîné de hauteur de voix chantée, robuste à l'accompagnement).

RMVPE : https://github.com/Dream-High/RMVPE, utilisé via le paquet `rmvpe-onnx` (MIT, inférence ONNX sur CPU).
Même format que track1/src/hum/melody.ts : une valeur par trame de 40 ms, demi-tons relatifs à la médiane,
None (null en JSON) si la trame n'est pas voisée.

Environnement (hors git), depuis la racine du dépôt :
  ~/bin/uv venv data/hum/py --python 3.12
  ~/bin/uv pip install --python data/hum/py/bin/python rmvpe-onnx==0.2.3 soundfile

Usage :
  data/hum/py/bin/python track1/scripts/hum/rmvpe.py files a.wav b.mp3        → JSON {fichier: contour} sur stdout
  data/hum/py/bin/python track1/scripts/hum/rmvpe.py catalog [--list data/hum/tracklist.json]
        [--out data/hum/contours-rmvpe] [--workers 4]
    Pour chaque identifiant Deezer : /track/{id} (au moins 150 ms entre deux appels), extrait de 30 s téléchargé
    aussitôt, contour calculé dans un processus de calcul, écrit dans <out>/<id>.json. Reprenable : les fichiers
    déjà présents sont sautés.
"""

from __future__ import annotations

import argparse

import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor, Future
from pathlib import Path

import numpy as np

FRAME = 0.04  # secondes par trame, comme melody.ts
VOICING = 0.5  # confiance RMVPE minimale pour une trame voisée
ROOT = Path(__file__).resolve().parents[3]

_model = None


def _get_model():
    global _model
    if _model is None:
        os.environ.setdefault("OMP_NUM_THREADS", "2")
        from rmvpe_onnx import RMVPE

        _model = RMVPE(device="cpu")
    return _model


def _median_smooth(x: np.ndarray, radius: int = 2) -> np.ndarray:
    out = np.full_like(x, np.nan)
    for i in range(len(x)):
        if np.isnan(x[i]):
            continue
        win = x[max(0, i - radius): i + radius + 1]
        win = win[~np.isnan(win)]
        out[i] = np.median(win)
    return out


def _drop_short_runs(x: np.ndarray, min_run: int = 3) -> np.ndarray:
    out = x.copy()
    i = 0
    while i < len(out):
        if np.isnan(out[i]):
            i += 1
            continue
        j = i
        while j < len(out) and not np.isnan(out[j]):
            j += 1
        if j - i < min_run:
            out[i:j] = np.nan
        i = j
    return out


def contour(audio: np.ndarray, sr: int) -> list[float | None]:
    """Contour de 40 ms en demi-tons relatifs à la médiane (None = non voisé)."""
    _, freq, conf, _ = _get_model().predict(audio.astype(np.float32), sr)
    midi = np.where((conf >= VOICING) & (freq > 50), 69 + 12 * np.log2(np.maximum(freq, 1e-6) / 440), np.nan)
    per = 4  # 4 trames RMVPE de 10 ms = 40 ms
    n = len(midi) // per
    frames = np.full(n, np.nan)
    for k in range(n):
        seg = midi[k * per: (k + 1) * per]
        seg = seg[~np.isnan(seg)]
        if len(seg) >= 2:
            frames[k] = np.median(seg)
    frames = _drop_short_runs(_median_smooth(frames))
    voiced = frames[~np.isnan(frames)]
    if len(voiced) == 0:
        return [None] * n
    frames = frames - np.median(voiced)
    return [None if np.isnan(v) else round(float(v), 1) for v in frames]


def _load(data: bytes | str) -> tuple[np.ndarray, int]:
    import soundfile as sf

    if isinstance(data, bytes):
        # libsndfile ne reconnaît pas un MP3 lu depuis la mémoire : on passe par un fichier temporaire
        import tempfile

        with tempfile.NamedTemporaryFile(suffix=".mp3") as tmp:
            tmp.write(data)
            tmp.flush()
            audio, sr = sf.read(tmp.name, dtype="float32", always_2d=False)
    else:
        audio, sr = sf.read(data, dtype="float32", always_2d=False)
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    return audio, sr


def _work(track: dict, mp3: bytes, out_dir: str) -> dict:
    """Processus de calcul : décode l'extrait, calcule le contour, écrit le cache."""
    t0 = time.time()
    try:
        audio, sr = _load(mp3)
        entry = {**track, "contour": contour(audio, sr)}
    except Exception as e:  # extrait illisible : on le note pour ne pas réessayer
        entry = {**track, "error": f"decode: {e}"}
    Path(out_dir, f"{track['trackId']}.json").write_text(json.dumps(entry))
    return {"trackId": track["trackId"], "seconds": time.time() - t0, "ok": "contour" in entry}


_last_call = 0.0


def _deezer(path: str) -> dict:
    global _last_call
    for _ in range(5):
        wait = _last_call + 0.15 - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_call = time.time()
        with urllib.request.urlopen(f"https://api.deezer.com{path}", timeout=20) as r:
            data = json.loads(r.read())
        if isinstance(data, dict) and data.get("error", {}).get("code") == 4:
            time.sleep(5)
            continue
        return data
    raise RuntimeError(f"quota Deezer : {path}")


def catalog(list_file: Path, out_dir: Path, workers: int) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    ids = [int(x) for x in json.loads(list_file.read_text())]
    todo = [i for i in ids if not (out_dir / f"{i}.json").exists()]
    print(f"{len(ids)} titres, {len(todo)} à calculer → {out_dir}", flush=True)
    started = time.time()
    done = failed = 0
    compute = 0.0
    pending: list[Future] = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for track_id in todo:
            while len(pending) >= workers * 2:  # pas trop d'extraits en mémoire
                pending[0].result()
                pending = [f for f in pending if not f.done()]
            try:
                t = _deezer(f"/track/{track_id}")
                if t.get("error") or not t.get("preview"):
                    (out_dir / f"{track_id}.json").write_text(json.dumps({"trackId": track_id, "error": "no_preview"}))
                    failed += 1
                    continue
                with urllib.request.urlopen(t["preview"], timeout=30) as r:  # aussitôt : l'URL expire
                    mp3 = r.read()
            except Exception as e:  # réseau : pas de cache, retenté à la prochaine relance
                print(f"✗ {track_id} : {e}", flush=True)
                failed += 1
                continue
            info = {"trackId": t["id"], "title": t["title"], "artist": t["artist"]["name"]}

            def report(f: Future) -> None:
                nonlocal done, compute
                r = f.result()
                done += 1
                compute += r["seconds"]
                if done % 50 == 0:
                    rate = done / (time.time() - started)
                    print(f"{done}/{len(todo)} · {rate:.2f} titres/s · calcul {compute / done:.2f} s/extrait/processus"
                          f" · reste ~{(len(todo) - done) / rate / 60:.0f} min", flush=True)

            fut = pool.submit(_work, info, mp3, str(out_dir))
            fut.add_done_callback(report)
            pending.append(fut)
        for f in pending:
            f.result()
    elapsed = time.time() - started
    print(f"fini : {done} contours, {failed} sans extrait, {elapsed / 60:.1f} min"
          f" ({compute / max(1, done):.2f} s de calcul par extrait et par processus)", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("files")
    f.add_argument("paths", nargs="+")
    c = sub.add_parser("catalog")
    c.add_argument("--list", default=str(ROOT / "data/hum/tracklist.json"))
    c.add_argument("--out", default=str(ROOT / "data/hum/contours-rmvpe"))
    c.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    if args.cmd == "files":
        result = {}
        for p in args.paths:
            audio, sr = _load(p)
            result[p] = contour(audio, sr)
        json.dump(result, sys.stdout)
    else:
        catalog(Path(args.list), Path(args.out), args.workers)


if __name__ == "__main__":
    main()
