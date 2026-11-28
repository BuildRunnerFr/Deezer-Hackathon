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
      --extra-index-url https://pypi.org/simple torch torchaudio numpy scipy soundfile soxr librosa demucs pyyaml
  (sur Mac, sans les deux options d'index : le torch de PyPI est déjà celui du processeur ; ffmpeg est facultatif)
  git clone --depth 1 https://github.com/luiginotmario/hum2song data/hum/h2s/code
  curl -L -o data/hum/h2s/poids/e2b_best.pt https://huggingface.co/luigir5/hum2song/resolve/main/e2b/best.pt
  curl -L -o data/hum/h2s/poids/rmvpe.pt https://huggingface.co/lj1995/VoiceConversionWebUI/resolve/main/rmvpe.pt

Usage (depuis la racine du dépôt) :
  data/hum/py/bin/python track1/scripts/hum/h2s.py liste            → data/hum/h2s/titres.json
  nice -n 15 data/hum/py/bin/python track1/scripts/hum/h2s.py catalogue [--workers 1]
        aperçus, voix, RMVPE (cache par titre dans data/hum/h2s/pistes/), puis data/hum/h2s/index.npz
  data/hum/py/bin/python track1/scripts/hum/h2s.py chercher a.wav [b.m4a …] [--top 5]   → JSON
  data/hum/py/bin/python track1/scripts/hum/h2s.py banc fichier=trackId … | --coherence 60
        top 1 / top 3 sur de vrais fredonnements, ou contrôle de cohérence sur des extraits des aperçus eux-mêmes
  data/hum/py/bin/python track1/scripts/hum/h2s.py serveur [--port 3317]
        garde les modèles en mémoire ; POST /chercher (corps WAV) → {"candidates": [...]}
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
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
QUERY_WINDOWS_S = (5.0, 7.0)  # sous-fenêtres de la requête (pas de 1,5 s, au moins 40 % voisées)
QUERY_HOP_S = 1.5
QUERY_MIN_VOICED = 0.4

sys.path.insert(0, str(CODE / "training" / "src"))
sys.path.insert(0, str(CODE / "docs" / "paper" / "scripts"))

# Titres de la démo et du rap français (recherche Deezer) ; la liste est complétée par les titres les plus suivis
# de la galaxie et par le classement Deezer France.
# Identifiants fixés : Menina de Vermelho, Papaoutai, Daddy chocolat, Another Love, RR 9.1, ONE TRACK MIND.
DEMO = [3045191821, 69879250, 1404533132, 65723649, 667799802, 3650665212]
QUERIES = [
    ("The White Stripes", "Seven Nation Army"), ("Stan Getz", "The Girl from Ipanema"), ("Passenger", "Let Her Go"), ("Ninho", "Jefe"), ("PNL", "Au DD"), ("Jul", "Tchikita"), ("Orelsan", "La quête"),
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
MAP_FILES = [ROOT / "data/map/map.json", *sorted(ROOT.parent.glob("*/data/map/map.json")), ROOT.parents[1] / "hackathon/data/map/map.json"]
SOCLE_FILES = ("home.json", "library.json")  # accueil et bibliothèque de la réplique (data/socle/)
GALAXY_TOP = 80
TARGET = 320  # le classement Deezer France complète jusque-là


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


def socle_tracks() -> list[dict]:
    """Titres de l'accueil et de la bibliothèque de la réplique (data/socle/), tels que la démo les montre."""
    found: dict[int, dict] = {}

    def walk(x) -> None:
        if isinstance(x, dict):
            if {"id", "title", "artist", "duration", "preview"} <= x.keys():
                found.setdefault(x["id"], x)
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    for name in SOCLE_FILES:
        f = ROOT / "data" / "socle" / name
        if f.exists():
            walk(json.loads(f.read_text()))
    return list(found.values())


def work_key(title: str, artist: str) -> str:
    """Même œuvre du même artiste (« (Remastered) », « - Radio Edit ») : un seul exemplaire dans le catalogue."""
    base = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", title).split(" - ")[0]
    return f"{_norm(base)}|{_norm(artist)}"


def cmd_liste(_args) -> None:
    H2S.mkdir(parents=True, exist_ok=True)
    titles: dict[int, dict] = {}
    works: set[str] = set()

    def add(t: dict | None, why: str) -> None:
        if not t or not t.get("id") or t["id"] in titles:
            return
        title, artist = t.get("title", ""), t.get("artist", {}).get("name", "")
        key = work_key(title, artist)
        if key not in works:
            works.add(key)
            titles[t["id"]] = {"trackId": t["id"], "title": title, "artist": artist, "source": why}

    for tid in DEMO:
        add(deezer(f"/track/{tid}"), "demo")
    for artist, title in QUERIES:
        t = resolve(artist, title)
        if t:
            add(t, "demo")
        else:
            print(f"introuvable : {artist} — {title}", file=sys.stderr)
    for t in socle_tracks():
        add(t, "socle")
    map_file = next((f for f in MAP_FILES if f.exists()), None)
    if map_file:
        nodes = sorted((n for n in json.loads(map_file.read_text()).get("nodes", []) if n.get("tid")), key=lambda n: -(n.get("f") or 0))
        for n in nodes[:GALAXY_TOP]:
            if n["tid"] not in titles:
                add(deezer(f"/track/{n['tid']}"), "galaxie")
    for t in deezer("/chart/0/tracks?limit=300").get("data", []):
        if len(titles) >= TARGET:
            break
        add(t, "classement")
    TITLES.write_text(json.dumps(list(titles.values()), ensure_ascii=False, indent=1))
    print(f"{len(titles)} titres → {TITLES}")


# ---------- audio ----------
def decode(path: str | Path, rate: int) -> np.ndarray:
    """mp3 ou wav (et tout format lu par ffmpeg s'il est installé) → mono float32 à `rate`."""
    if not shutil.which("ffmpeg"):  # Mac sans ffmpeg : libsndfile lit le mp3 et le wav, soxr rééchantillonne
        import soundfile as sf
        import soxr
        data, source_rate = sf.read(str(path), dtype="float32", always_2d=True)
        mono = data.mean(axis=1)
        return (soxr.resample(mono, source_rate, rate) if source_rate != rate else mono).astype(np.float32)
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
        payload = torch.load(WEIGHTS / "e2b_best.pt", map_location="cpu", weights_only=True)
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
        part = TRACKS / f"{tid}.part.npz"
        np.savez_compressed(part, vocals=f0_track(voc), mix=f0_track(mix))
        part.replace(TRACKS / f"{tid}.npz")  # un calcul interrompu ne laisse pas de piste tronquée
        return {"trackId": tid, "ok": True, "s": time.time() - t0}
    except Exception as e:  # aperçu illisible : noté, pas retenté
        return {"trackId": tid, "ok": False, "error": str(e)[:200], "s": time.time() - t0}


def cmd_catalogue(args) -> None:
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    TRACKS.mkdir(parents=True, exist_ok=True)
    titles = json.loads(TITLES.read_text())
    todo = [t["trackId"] for t in titles if not (TRACKS / f"{t['trackId']}.npz").exists()]
    print(f"{len(titles)} titres, {len(todo)} à calculer", flush=True)
    os.environ.setdefault("H2S_THREADS", str(max(1, min(4, (os.cpu_count() or 4) // args.workers))))
    started = time.time()
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = []
        for tid in todo:
            mp3 = PREVIEWS / f"{tid}.mp3"
            if not mp3.exists():
                try:
                    t = deezer(f"/track/{tid}")
                    if not t.get("preview"):
                        print(f"✗ {tid} : pas d'aperçu", flush=True)
                        continue
                    with urllib.request.urlopen(t["preview"], timeout=30) as r:  # aussitôt : l'URL expire
                        part = mp3.with_suffix(".part")
                        part.write_bytes(r.read())
                        part.replace(mp3)  # jamais d'aperçu tronqué en cache
                except Exception as e:  # réseau : la relance reprendra ce titre
                    print(f"✗ {tid} : aperçu non téléchargé ({str(e)[:120]})", flush=True)
                    continue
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
    part = INDEX.with_name(INDEX.stem + ".part.npz")
    np.savez(part, ids=np.array(ids), starts=np.array(starts, dtype=np.float32), vectors=vecs.astype(np.float32),
             meta=json.dumps(meta, ensure_ascii=False))
    part.replace(INDEX)  # le serveur qui tourne ne lit jamais un index à moitié écrit
    print(f"index : {len(meta)} titres, {len(ids)} fenêtres ({empty} titres sans voix) → {INDEX}", flush=True)


def cmd_contours_locaux(_args) -> None:
    """Index du moteur local (melody.ts) sur le même catalogue, tiré des courbes RMVPE du mélange déjà calculées :
    trames de 40 ms en demi-tons relatifs, comme rmvpe.py. Sert au banc (h2s-essais.ts), sans second calcul."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import rmvpe
    tracks = []
    for t in json.loads(TITLES.read_text()):
        f = TRACKS / f"{t['trackId']}.npz"
        if not f.exists():
            continue
        f0, conf = np.load(f)["mix"]
        midi = np.where((conf >= rmvpe.VOICING) & (f0 > 50), 69 + 12 * np.log2(np.maximum(f0, 1e-6) / 440), np.nan)
        frames = np.full(len(midi) // 4, np.nan)
        for k in range(len(frames)):
            seg = midi[k * 4:(k + 1) * 4]
            seg = seg[~np.isnan(seg)]
            if len(seg) >= 2:
                frames[k] = np.median(seg)
        frames = rmvpe._drop_short_runs(rmvpe._median_smooth(frames))
        if np.all(np.isnan(frames)):
            continue
        frames = frames - np.nanmedian(frames)
        tracks.append({"trackId": t["trackId"], "title": t["title"], "artist": t["artist"],
                       "contours": [[None if np.isnan(v) else round(float(v), 1) for v in frames]]})
    out = H2S / "index-local.json"
    out.write_text(json.dumps({"version": 1, "tracks": tracks}, ensure_ascii=False))
    print(f"{len(tracks)} titres → {out}")


# ---------- recherche ----------
_index = None
_index_stamp = None


def load_index():
    """L'index, relu dès que le fichier change : le serveur voit le catalogue s'enrichir sans redémarrer."""
    global _index, _index_stamp
    try:
        st = INDEX.stat()
        stamp = (str(INDEX), st.st_mtime_ns, st.st_size)
        if _index is None or stamp != _index_stamp:
            with np.load(INDEX) as z:
                _index = (z["ids"], z["starts"], z["vectors"], {m["trackId"]: m for m in json.loads(str(z["meta"]))})
            _index_stamp = stamp
    except Exception:
        if _index is None:
            raise
    return _index


def query_windows(q: np.ndarray) -> list[np.ndarray]:
    """La requête entière, puis ses morceaux de 5 et 7 s : un passage mal chanté ne décide plus seul. Mesuré sur
    256 requêtes déformées (top 1 : 73 → 78 %) et sur le banc de synthèse avec ACRCloud (23 → 27 sur 39)."""
    from hum2song.contour.features import FRAME_S, trim_unvoiced
    out = [q]
    hop = int(QUERY_HOP_S / FRAME_S)
    for seconds in QUERY_WINDOWS_S:
        n = int(seconds / FRAME_S)
        if len(q) > n + int(0.5 / FRAME_S):
            for start in [*range(0, len(q) - n, hop), len(q) - n]:
                w = q[start:start + n]
                if np.mean(~np.isnan(w)) >= QUERY_MIN_VOICED:
                    out.append(trim_unvoiced(w))
    return out


def rank_contour(contour: np.ndarray, top: int = 5) -> list[dict]:
    from hum2song.contour.evaluate import query_contour
    from hum2song.contour.features import FRAME_S
    q = query_contour(contour)
    if np.sum(~np.isnan(q)) * FRAME_S < QUERY_MIN_VOICED_S:
        return []
    ids, starts, vecs, meta = load_index()
    # Score d'un titre : moyenne de (meilleure fenêtre du titre pour la requête entière) et (moyenne de cette
    # meilleure fenêtre sur la requête entière et ses sous-fenêtres).
    sims = embed(query_windows(q)) @ vecs.T
    tids, column = np.unique(ids, return_inverse=True)
    per_track = np.full((len(sims), len(tids)), -np.inf, dtype=np.float32)
    for row, values in zip(per_track, sims):
        np.maximum.at(row, column, values)
    scores = (per_track[0] + per_track.mean(axis=0)) / 2
    best: dict[int, tuple[float, float]] = {}
    for k, tid in enumerate(tids):
        own = np.flatnonzero(column == k)
        best[int(tid)] = (float(scores[k]), float(starts[own[np.argmax(sims[0][own])]]))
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
    # Préchauffage sur 6 s d'un signal calculé (rien n'est joué) : la première vraie recherche tient dans le délai de l'app.
    t = np.arange(8 * RATE) / RATE
    warm = (0.3 * np.sin(2 * np.pi * (220 + 40 * np.floor(t % 4)) * t)).astype(np.float32)
    search_audio(warm, 1)
    last_used = [time.time()]

    def keep_warm() -> None:
        """Après une pause, macOS compresse la mémoire des modèles et la première recherche dépasse le délai de
        l'application : une recherche à vide toutes les 30 s d'inactivité les garde en mémoire."""
        while True:
            time.sleep(5)
            if time.time() - last_used[0] >= 30:
                with lock:
                    search_audio(warm, 1)
                last_used[0] = time.time()

    threading.Thread(target=keep_warm, daemon=True).start()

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
                last_used[0] = time.time()
                ms = round(1000 * (time.time() - t0))
                best = f"{res[0]['score']:.3f} {res[0]['artist']} — {res[0]['title']}" if res else "rien"
                print(f"{time.strftime('%H:%M:%S')} recherche {ms} ms : {best}", flush=True)
                self._send(200, {"candidates": res, "ms": ms})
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
    c.add_argument("--workers", type=int, default=1)
    sub.add_parser("index")
    q = sub.add_parser("chercher")
    q.add_argument("paths", nargs="+")
    q.add_argument("--top", type=int, default=5)
    b = sub.add_parser("banc")
    b.add_argument("cas", nargs="*")
    b.add_argument("--coherence", type=int, default=0)
    b.add_argument("--deforme", action="store_true")
    sub.add_parser("contours-locaux")
    s = sub.add_parser("serveur")
    s.add_argument("--port", type=int, default=3317)
    a = p.parse_args()
    {"liste": cmd_liste, "catalogue": cmd_catalogue, "index": lambda _a: build_index(), "chercher": cmd_chercher,
     "contours-locaux": cmd_contours_locaux,
     "banc": cmd_banc, "serveur": cmd_serveur}[a.cmd](a)


if __name__ == "__main__":
    main()
