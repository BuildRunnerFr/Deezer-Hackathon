"""Second avis local du fredonnement : l'encodeur de mélodies hum2song (modèle préentraîné, jamais réentraîné ici).

hum2song (Luigi Rivolta, 2026, arXiv:2610.25371) transforme une courbe de hauteur (F0, la fréquence de la voix
image par image) en un vecteur de 256 nombres. Deux airs proches donnent deux vecteurs proches : on compare un
fredonnement aux titres par similarité cosinus (1 = même direction, 0 = sans rapport).
  Poids : https://huggingface.co/luigir5/hum2song (E2b, CC BY 4.0), téléchargés dans data/hum/h2s/poids/.
  Code  : https://github.com/luiginotmario/hum2song, cloné dans data/hum/h2s/code/ (sans licence publiée : on
          l'importe depuis ce clone local, on n'en recopie rien dans le dépôt).
  RMVPE : poids RVC `rmvpe.pt` (extraction de la hauteur de la voix chantée), même chaîne que l'article.

Protocole de l'article (docs/DECISIONS.md D-014 et D-017 du dépôt hum2song) :
  titre        : aperçu Deezer de 30 s → voix isolée par htdemucs → RMVPE → fenêtres de 8, 10 et 12 s
                 (pas de 2 s, gardées si au moins 25 % voisées) → un vecteur par fenêtre.
  fredonnement : RMVPE sur l'enregistrement → courbe nettoyée → un vecteur.
  score        : meilleure similarité cosinus parmi les fenêtres du titre.

Tout reste hors git dans data/hum/h2s/ (données Deezer et poids). Environnement (depuis la racine du dépôt) :
  ~/.local/bin/uv venv data/hum/py --python 3.12
  ~/.local/bin/uv pip install --python data/hum/py/bin/python --index-url https://download.pytorch.org/whl/cpu \
      --extra-index-url https://pypi.org/simple torch torchaudio numpy scipy soundfile librosa demucs
  git clone --depth 1 https://github.com/luiginotmario/hum2song data/hum/h2s/code
  curl -L -o data/hum/h2s/poids/e2b_best.pt https://huggingface.co/luigir5/hum2song/resolve/main/e2b/best.pt
  curl -L -o data/hum/h2s/poids/rmvpe.pt https://huggingface.co/lj1995/VoiceConversionWebUI/resolve/main/rmvpe.pt

Usage (depuis la racine du dépôt) :
  data/hum/py/bin/python track1/scripts/hum/h2s.py liste            → data/hum/h2s/titres.json
  data/hum/py/bin/python track1/scripts/hum/h2s.py catalogue [--workers 4]
        aperçus, voix, RMVPE (cache par titre dans data/hum/h2s/pistes/), puis data/hum/h2s/index.npz
  data/hum/py/bin/python track1/scripts/hum/h2s.py chercher a.wav [b.m4a …] [--top 5]   → JSON
  data/hum/py/bin/python track1/scripts/hum/h2s.py banc fichier=trackId … | --coherence 60
        top 1 / top 3 sur de vrais fredonnements, ou contrôle de cohérence sur des extraits des aperçus eux-mêmes
  data/hum/py/bin/python track1/scripts/hum/h2s.py serveur [--port 3311]
        garde les modèles en mémoire ; POST /chercher (corps WAV) → {"candidates": [...]}
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
H2S = ROOT / "data" / "hum" / "h2s"
CODE = H2S / "code"
WEIGHTS = H2S / "poids"
PREVIEWS = H2S / "apercus"
TRACKS = H2S / "pistes"
INDEX = H2S / "index.npz"
TITLES = H2S / "titres.json"

RATE = 16000            # RMVPE
DEMUCS_RATE = 44100     # htdemucs
WINDOWS_S = (8.0, 10.0, 12.0)
HOP_S = 2.0
MIN_VOICED = 0.25
QUERY_MIN_VOICED_S = 1.0

sys.path.insert(0, str(CODE / "training" / "src"))
sys.path.insert(0, str(CODE / "docs" / "paper" / "scripts"))

# Titres de la démo et du rap français (recherche Deezer) ; la liste est complétée par les titres les plus suivis
# de la galaxie et par le classement Deezer France.
DEMO = [3045191821, 1404533132]  # Menina de Vermelho (MC Menor JP) ; Daddy chocolat (Koba LaD)
QUERIES = [
    ("Stromae", "Papaoutai"), ("Passenger", "Let Her Go"), ("Tom Odell", "Another Love"), ("Naïka", "ONE TRACK MIND"),
    ("Koba LaD", "RR 9.1"), ("Ninho", "Jefe"), ("PNL", "Au DD"), ("Jul", "Tchikita"), ("Orelsan", "La quête"),
    ("SDM", "Bolide allemand"), ("Aya Nakamura", "Djadja"), ("Niska", "Réseaux"), ("Damso", "Macarena"),
    ("Booba", "DKR"), ("Nekfeu", "On verra"), ("Lomepal", "Trop beau"), ("Werenoi", "Solitaire"),
    ("Tiakola", "Meuda"), ("Gims", "Sapés comme jamais"), ("Soolking", "Suavemente"),
    ("Stromae", "Alors on danse"), ("Angèle", "Balance ton quoi"), ("Indila", "Dernière danse"),
    ("MC Kevinho", "Olha a Explosão"), ("Anitta", "Envolver"), ("MC Fioti", "Bum Bum Tam Tam"),
    ("Jorge Ben Jor", "Mas que nada"), ("Central Cee", "Doja"), ("Dave", "Sprinter"),
    ("Amy Winehouse", "Rehab"), ("Bill Withers", "Ain't No Sunshine"), ("Louis Armstrong", "What a Wonderful World"),
    ("Aretha Franklin", "Respect"), ("Daft Punk", "Get Lucky"), ("The Weeknd", "Blinding Lights"),
    ("Ed Sheeran", "Shape of You"), ("Adele", "Rolling in the Deep"), ("Queen", "Bohemian Rhapsody"),
    ("Michael Jackson", "Billie Jean"), ("Coldplay", "Viva La Vida"),
    ("Zaz", "Je veux"), ("The Beatles", "Hey Jude"), ("Ben E. King", "Stand By Me"), ("Édith Piaf", "La vie en rose"),
    ("Joe Dassin", "Les Champs-Élysées"), ("Luis Fonsi", "Despacito"), ("Toto", "Africa"), ("Dua Lipa", "Levitating"),
    ("Harry Styles", "As It Was"), ("Billie Eilish", "bad guy"), ("Imagine Dragons", "Believer"), ("Vianney", "Je m'en vais"),
]
MAP_FILES = [ROOT / "data/map/map.json", ROOT.parent / "carte/data/map/map.json", ROOT.parents[1] / "hackathon/data/map/map.json"]
GALAXY_TOP = 30
CHART_TOP = 30


# ---------- API Deezer : au plus un appel toutes les 150 ms ----------
_last = 0.0


def deezer(path: str) -> dict:
    global _last
    for _ in range(5):
        wait = _last + 0.15 - time.time()
        if wait > 0:
            time.sleep(wait)
        _last = time.time()
        with urllib.request.urlopen(f"https://api.deezer.com{path}", timeout=20) as r:
            data = json.loads(r.read())
        if isinstance(data, dict) and data.get("error", {}).get("code") == 4:
            time.sleep(5)
            continue
        return data
    raise RuntimeError(f"quota Deezer : {path}")


def _norm(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if c.isalnum())


def resolve(artist: str, title: str) -> dict | None:
    for q in (f'artist:"{artist}" track:"{title}"', f"{artist} {title}"):
        res = deezer(f"/search?q={urllib.parse.quote(q)}&limit=10")
        for t in res.get("data", []):
            a = _norm(t.get("artist", {}).get("name", ""))
            if a and (_norm(artist) in a or a in _norm(artist)):
                return t
    return None


def cmd_liste(_args) -> None:
    H2S.mkdir(parents=True, exist_ok=True)
    titles: dict[int, dict] = {}

    def add(t: dict, why: str) -> None:
        if t and t.get("id") and t["id"] not in titles:
            titles[t["id"]] = {"trackId": t["id"], "title": t.get("title", ""), "artist": t.get("artist", {}).get("name", ""), "source": why}

    for tid in DEMO:
        add(deezer(f"/track/{tid}"), "demo")
    for artist, title in QUERIES:
        t = resolve(artist, title)
        if t:
            add(t, "demo")
        else:
            print(f"introuvable : {artist} — {title}", file=sys.stderr)
    map_file = next((f for f in MAP_FILES if f.exists()), None)
    if map_file:
        nodes = sorted((n for n in json.loads(map_file.read_text()).get("nodes", []) if n.get("tid")), key=lambda n: -(n.get("f") or 0))
        for n in nodes[:GALAXY_TOP]:
            if n["tid"] not in titles:
                add(deezer(f"/track/{n['tid']}"), "galaxie")
    for t in deezer(f"/chart/0/tracks?limit={CHART_TOP}").get("data", []):
        add(t, "classement")
    TITLES.write_text(json.dumps(list(titles.values()), ensure_ascii=False, indent=1))
    print(f"{len(titles)} titres → {TITLES}")


# ---------- audio ----------
def decode(path: str | Path, rate: int) -> np.ndarray:
    """Tout format lisible par ffmpeg (mp3, wav, m4a…) → mono float32 à `rate`."""
    out = subprocess.run(
        ["ffmpeg", "-nostdin", "-loglevel", "error", "-i", str(path), "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(out, dtype=np.float32).copy()


_models: dict = {}


def models(need_demucs: bool = False) -> dict:
    import torch
    torch.set_num_threads(int(os.environ.get("H2S_THREADS", "4")))
    if "encoder" not in _models:
        from hum2song.contour.config import ContourConfig
        from hum2song.contour.model import ContourEncoder
        payload = torch.load(WEIGHTS / "e2b_best.pt", map_location="cpu", weights_only=False)
        cfg = ContourConfig(**payload["config"])
        enc = ContourEncoder(dim=cfg.dim, layers=cfg.layers, heads=cfg.heads, dropout=cfg.dropout, out_dim=cfg.out_dim,
                             temperature_init=cfg.temperature_init)
        enc.load_state_dict(payload["model"])
        _models["encoder"] = enc.eval()
    if "rmvpe" not in _models:
        from hum2song.contour.trackers import load_rmvpe
        _models["rmvpe"] = load_rmvpe(WEIGHTS / "rmvpe.pt", torch.device("cpu"))
    if need_demucs and "demucs" not in _models:
        from demucs.pretrained import get_model
        _models["demucs"] = get_model("htdemucs").eval()
    return _models


def vocals_16k(audio_44k: np.ndarray) -> np.ndarray:
    import torch
    import torchaudio.functional as AF
    from demucs.apply import apply_model
    sep = models(need_demucs=True)["demucs"]
    wav = torch.from_numpy(np.stack([audio_44k, audio_44k]))
    mean, std = wav.mean(), wav.std().clamp_min(1e-8)
    with torch.no_grad():
        stems = apply_model(sep, ((wav - mean) / std)[None], device="cpu", shifts=0, progress=False)
    voc = (stems[0, sep.sources.index("vocals")] * std + mean).mean(dim=0)
    return AF.resample(voc, DEMUCS_RATE, RATE).numpy().astype(np.float32)


def f0_track(audio_16k: np.ndarray) -> np.ndarray:
    from hum2song.contour.trackers import rmvpe_track
    return rmvpe_track(models()["rmvpe"], audio_16k)


def contour_of(track: np.ndarray) -> np.ndarray:
    from hum2song.contour.features import rmvpe_contour
    return rmvpe_contour(track)


def embed(contours: list[np.ndarray]) -> np.ndarray:
    from hum2song.contour.evaluate import embed_contours
    import torch
    return embed_contours(models()["encoder"], contours, torch.device("cpu"), batch_size=64)


def windows(contour: np.ndarray) -> list[tuple[float, np.ndarray]]:
    from hum2song.contour.data import seconds_to_frames
    from hum2song.contour.features import FRAME_S, trim_unvoiced
    out = []
    hop = seconds_to_frames(HOP_S)
    for length in (seconds_to_frames(s) for s in WINDOWS_S):
        for start in range(0, max(len(contour) - length, 0) + 1, hop):
            w = contour[start:start + length]
            if np.mean(~np.isnan(w)) >= MIN_VOICED:
                out.append((start * FRAME_S, trim_unvoiced(w)))
    return out


# ---------- catalogue ----------
def _track_work(tid: int) -> dict:
    """Processus de calcul : aperçu en cache → voix → RMVPE (voix et mélange), écrit pistes/<id>.npz."""
    t0 = time.time()
    mp3 = PREVIEWS / f"{tid}.mp3"
    try:
        voc = vocals_16k(decode(mp3, DEMUCS_RATE))
        mix = decode(mp3, RATE)
        np.savez_compressed(TRACKS / f"{tid}.npz", vocals=f0_track(voc), mix=f0_track(mix))
        return {"trackId": tid, "ok": True, "s": time.time() - t0}
    except Exception as e:  # aperçu illisible : noté, pas retenté
        return {"trackId": tid, "ok": False, "error": str(e)[:200], "s": time.time() - t0}


def cmd_catalogue(args) -> None:
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    TRACKS.mkdir(parents=True, exist_ok=True)
    titles = json.loads(TITLES.read_text())
    todo = [t["trackId"] for t in titles if not (TRACKS / f"{t['trackId']}.npz").exists()]
    print(f"{len(titles)} titres, {len(todo)} à calculer", flush=True)
    os.environ["H2S_THREADS"] = str(max(1, 16 // args.workers))
    started = time.time()
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = []
        for tid in todo:
            mp3 = PREVIEWS / f"{tid}.mp3"
            if not mp3.exists():
                t = deezer(f"/track/{tid}")
                if not t.get("preview"):
                    print(f"✗ {tid} : pas d'aperçu", flush=True)
                    continue
                with urllib.request.urlopen(t["preview"], timeout=30) as r:  # aussitôt : l'URL expire
                    mp3.write_bytes(r.read())
            futures.append(pool.submit(_track_work, tid))
        for k, f in enumerate(futures, 1):
            r = f.result()
            print(f"{k}/{len(futures)} {r['trackId']} {'ok' if r['ok'] else '✗ ' + r.get('error', '')} {r['s']:.1f} s"
                  f" (écoulé {time.time() - started:.0f} s)", flush=True)
    build_index()


def build_index(source: str = "vocals") -> None:
    titles = {t["trackId"]: t for t in json.loads(TITLES.read_text())}
    ids, starts, conts = [], [], []
    empty = 0
    for tid in titles:
        f = TRACKS / f"{tid}.npz"
        if not f.exists():
            continue
        wins = windows(contour_of(np.load(f)[source]))
        if not wins and source == "vocals":  # pas de voix détectée : RMVPE sur le mélange (repli de l'article)
            wins = windows(contour_of(np.load(f)["mix"]))
        if not wins:
            empty += 1
            continue
        for s, c in wins:
            ids.append(tid)
            starts.append(s)
            conts.append(c)
    vecs = embed(conts)
    meta = [titles[i] for i in dict.fromkeys(ids)]
    np.savez(INDEX, ids=np.array(ids), starts=np.array(starts, dtype=np.float32), vectors=vecs.astype(np.float32),
             meta=json.dumps(meta, ensure_ascii=False))
    print(f"index : {len(meta)} titres, {len(ids)} fenêtres ({empty} titres sans voix) → {INDEX}", flush=True)


# ---------- recherche ----------
_index = None


def load_index():
    global _index
    if _index is None:
        z = np.load(INDEX)
        _index = (z["ids"], z["starts"], z["vectors"], {m["trackId"]: m for m in json.loads(str(z["meta"]))})
    return _index


def rank_contour(contour: np.ndarray, top: int = 5) -> list[dict]:
    from hum2song.contour.evaluate import query_contour
    from hum2song.contour.features import FRAME_S
    q = query_contour(contour)
    if np.sum(~np.isnan(q)) * FRAME_S < QUERY_MIN_VOICED_S:
        return []
    ids, starts, vecs, meta = load_index()
    sims = vecs @ embed([q])[0]
    best: dict[int, tuple[float, float]] = {}
    for i in np.argsort(-sims):
        tid = int(ids[i])
        if tid not in best:
            best[tid] = (float(sims[i]), float(starts[i]))
    ranked = sorted(best.items(), key=lambda kv: -kv[1][0])
    return [{"trackId": tid, "title": meta[tid]["title"], "artist": meta[tid]["artist"], "score": round(s, 4),
             "startS": round(st, 1)} for tid, (s, st) in ranked[:top]]


def search_audio(path_or_samples, top: int = 5) -> list[dict]:
    audio = decode(path_or_samples, RATE) if isinstance(path_or_samples, (str, Path)) else path_or_samples
    return rank_contour(contour_of(f0_track(audio)), top)


def cmd_chercher(args) -> None:
    json.dump({p: search_audio(p, args.top) for p in args.paths}, sys.stdout, ensure_ascii=False, indent=1)
    print()


def deform(c: np.ndarray, rng) -> tuple[np.ndarray, str]:
    """Écarts d'un fredonnement amateur, appliqués à la courbe (aucun son n'est produit) : tempo de 0,8 à 1,25,
    justesse qui dérive d'un demi-ton au plus, intervalles écrasés ou élargis de 20 %, bruit de 0,3 demi-ton par
    trame et des trous de 200 ms (un sur quatre)."""
    stretch = float(np.exp(rng.uniform(np.log(0.8), np.log(1.25))))
    n = max(int(len(c) * stretch), 2)
    pos = np.linspace(0, len(c) - 1, n)
    out = c[np.round(pos).astype(int)].astype(np.float64)
    voiced = ~np.isnan(out)
    out[voiced] += np.linspace(0, rng.uniform(-1, 1), n)[voiced] + rng.normal(0, 0.3, voiced.sum())
    med = np.nanmedian(out) if voiced.any() else 0.0
    out = med + (out - med) * rng.uniform(0.8, 1.2)
    for start in range(0, n, 10):
        if rng.random() < 0.25:
            out[start:start + 10] = np.nan
    return out.astype(np.float32), f"tempo ×{stretch:.2f}"


def cmd_banc(args) -> None:
    ids, _, _, meta = load_index()
    names = {tid: f"{m['artist']} — {m['title']}" for tid, m in meta.items()}
    cases = []
    if args.coherence:
        # Contrôle de cohérence : un extrait de 10 s du MÉLANGE de l'aperçu (RMVPE sans séparation de voix, donc une
        # autre chaîne que l'index) sert de requête. Ce n'est pas un vrai fredonnement : seulement la preuve que la
        # chaîne retrouve un titre quand la mélodie est là.
        from hum2song.contour.features import FRAME_S
        rng = np.random.default_rng(20261128)
        pool = list(dict.fromkeys(int(i) for i in ids))
        for tid in rng.choice(pool, size=min(args.coherence, len(pool)), replace=False):
            c = contour_of(np.load(TRACKS / f"{tid}.npz")["mix"])
            n = int(10 / FRAME_S)
            starts = [s for s in range(0, max(len(c) - n, 1), int(1 / FRAME_S)) if np.mean(~np.isnan(c[s:s + n])) >= 0.4]
            if starts:
                s = int(rng.choice(starts))
                q = c[s:s + n]
                label = f"extrait {tid} à {s * FRAME_S:.0f} s"
                if args.deforme:
                    q, how = deform(q, rng)
                    label += f" ({how})"
                cases.append((label, int(tid), q))
    for pair in args.cas:
        f, tid = pair.rsplit("=", 1)
        cases.append((f, int(tid), contour_of(f0_track(decode(f, RATE)))))
    top1 = top3 = 0
    for label, tid, c in cases:
        res = rank_contour(c, top=len(meta))
        rank = next((k + 1 for k, r in enumerate(res) if r["trackId"] == tid), None)
        top1 += rank == 1
        top3 += bool(rank and rank <= 3)
        print(f"{label} → attendu {names.get(tid, tid)} : rang {rank or 'absent'}")
        for k, r in enumerate(res[:3]):
            print(f"   {k + 1}. {r['score']:.3f}  {r['artist']} — {r['title']}{'  ←' if r['trackId'] == tid else ''}")
    n = max(1, len(cases))
    print(f"\n{len(cases)} requêtes, {len(meta)} titres : top 1 {top1}/{len(cases)} ({100 * top1 / n:.0f} %), "
          f"top 3 {top3}/{len(cases)} ({100 * top3 / n:.0f} %)")


def cmd_serveur(args) -> None:
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import threading
    lock = threading.Lock()
    models()
    load_index()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self._send(200, {"ok": True, "titres": len(load_index()[3])})

        def do_POST(self):
            if self.path != "/chercher":
                return self._send(404, {"error": "not_found"})
            n = int(self.headers.get("content-length") or 0)
            if n <= 0 or n > 10 * 1024 * 1024:
                return self._send(400, {"error": "bad_body"})
            body = self.rfile.read(n)
            import tempfile
            t0 = time.time()
            try:
                with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
                    tmp.write(body)
                    tmp.flush()
                    with lock:
                        res = search_audio(tmp.name, 5)
                self._send(200, {"candidates": res, "ms": round(1000 * (time.time() - t0))})
            except Exception:
                self._send(422, {"error": "unreadable_audio"})

        def _send(self, status, data):
            raw = json.dumps(data, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("content-length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    print(f"hum2song : http://127.0.0.1:{args.port}/chercher", flush=True)
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("liste")
    c = sub.add_parser("catalogue")
    c.add_argument("--workers", type=int, default=4)
    sub.add_parser("index")
    q = sub.add_parser("chercher")
    q.add_argument("paths", nargs="+")
    q.add_argument("--top", type=int, default=5)
    b = sub.add_parser("banc")
    b.add_argument("cas", nargs="*")
    b.add_argument("--coherence", type=int, default=0)
    b.add_argument("--deforme", action="store_true")
    s = sub.add_parser("serveur")
    s.add_argument("--port", type=int, default=3311)
    a = p.parse_args()
    {"liste": cmd_liste, "catalogue": cmd_catalogue, "index": lambda _a: build_index(), "chercher": cmd_chercher,
     "banc": cmd_banc, "serveur": cmd_serveur}[a.cmd](a)


if __name__ == "__main__":
    main()
