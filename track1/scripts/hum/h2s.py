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
import urllib.error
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
# Une fenêtre toutes les secondes (2 s auparavant). Sur 600 requêtes déformées neuves, débuts hors grille, à 2 966
# titres : bon titre 1er 94,5 % contre 91,3 % (21 gagnées, 2 perdues) ; synthèse top 3 +1 ; vrais essais inchangés.
HOP_S = 1.0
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


# ---------- gros catalogue ----------
BIG_TITLES = H2S / "titres-gros.json"
VECTORS = H2S / "vecteurs"            # un fichier par titre : courbe de hauteur et vecteurs, le cache de reprise
DATASET_TOP = H2S / "dataset-top.json"
SHARD = 500                           # titres par fichier d'index
CHART_GENRES = (132, 116, 152, 113, 165, 85, 106, 466, 144, 52, 169, 197, 2, 12, 75, 464, 84)  # /genre de Deezer


def cmd_grande_liste(args) -> None:
    """data/hum/h2s/titres-gros.json : les 320 déjà faits, puis les titres les plus écoutés des artistes de
    h2s_artistes.py, les classements Deezer (France et genres), puis le dataset par popularité. Reprenable."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from h2s_artistes import FRANCAIS, INTERNATIONAUX, names
    titles: dict[int, dict] = {}
    works: set[str] = set()

    def add(t: dict | None, why: str) -> None:
        if len(titles) >= args.cible or not t or not t.get("id") or t["id"] in titles:
            return
        title, artist = t.get("title", ""), t.get("artist", {}).get("name", "")
        key = work_key(title, artist)
        if key not in works:
            works.add(key)
            titles[t["id"]] = {"trackId": t["id"], "title": title, "artist": artist, "source": why}

    def save() -> None:
        part = BIG_TITLES.with_suffix(".part")
        part.write_text(json.dumps(list(titles.values()), ensure_ascii=False))
        part.replace(BIG_TITLES)
        print(f"{len(titles)} titres", flush=True)

    for f in (TITLES, BIG_TITLES):
        if f.exists():
            for t in json.loads(f.read_text()):
                add({"id": t["trackId"], "title": t["title"], "artist": {"name": t["artist"]}}, t.get("source", ""))

    def safe(path: str) -> list[dict]:
        try:
            return deezer(path).get("data", [])
        except Exception as e:
            print(f"✗ {path} : {str(e)[:100]}", file=sys.stderr)
            return []

    for k, (name, top) in enumerate([(n, 10) for n in names(FRANCAIS)] + [(n, 7) for n in names(INTERNATIONAUX)]):
        if len(titles) >= args.cible:
            break
        found = [a for a in safe(f"/search/artist?q={urllib.parse.quote(name)}&limit=5") if _norm(a.get("name", "")) == _norm(name)]
        if not found:
            print(f"artiste introuvable : {name}", file=sys.stderr)
            continue
        artist = max(found, key=lambda a: a.get("nb_fan", 0))
        for t in safe(f"/artist/{artist['id']}/top?limit={top}"):
            add(t, "artiste")
        if k % 40 == 39:
            save()
    for t in safe("/chart/0/tracks?limit=300"):
        add(t, "classement")
    for genre in CHART_GENRES:
        for t in safe(f"/chart/{genre}/tracks?limit=45"):
            add(t, "classement")
    save()
    if DATASET_TOP.exists():
        for k, (artist, title) in enumerate(json.loads(DATASET_TOP.read_text())):
            if len(titles) >= args.cible:
                break
            if work_key(title, artist) in works:
                continue
            try:
                add(resolve(artist, title), "dataset")
            except Exception as e:
                print(f"✗ {artist} — {title} : {str(e)[:100]}", file=sys.stderr)
            if k % 200 == 199:
                save()
    else:
        print(f"{DATASET_TOP} absent : liste sans le dataset (voir h2s_dataset_top.py)", file=sys.stderr)
    save()


def _vector_work(task: tuple[int, bool]) -> dict:
    """Un processus de calcul : aperçu → (voix isolée si demandée) → RMVPE → fenêtres → vecteurs, mis en cache."""
    tid, voice = task
    t0 = time.time()
    mp3 = PREVIEWS / f"{tid}.mp3"
    try:
        if not mp3.exists():
            t = deezer(f"/track/{tid}")
            if not t.get("preview"):
                return {"trackId": tid, "ok": False, "error": "pas d'aperçu", "final": True}
            with urllib.request.urlopen(t["preview"], timeout=30) as r:  # aussitôt : l'URL expire
                part = PREVIEWS / f"{tid}.part"
                part.write_bytes(r.read())
                part.replace(mp3)
    except Exception as e:
        offline = isinstance(e, urllib.error.URLError) and not isinstance(e, urllib.error.HTTPError)
        return {"trackId": tid, "ok": False, "error": str(e)[:120], "final": False, "offline": offline}
    try:
        audio = vocals_16k(decode(mp3, DEMUCS_RATE)) if voice else decode(mp3, RATE)
        track = f0_track(audio)
        wins = windows(contour_of(track))
        vecs = embed([c for _, c in wins]) if wins else np.zeros((0, 256), dtype=np.float32)
        part = VECTORS / f"{tid}.part.npz"
        np.savez(part, starts=np.array([s for s, _ in wins], dtype=np.float32), vectors=vecs.astype(np.float32),
                 f0=track.astype(np.float32), method="voix" if voice else "melange", hop=HOP_S)
        part.replace(VECTORS / f"{tid}.npz")
        mp3.unlink(missing_ok=True)  # le cache de reprise est le vecteur : l'extrait ne reste pas sur le disque
        return {"trackId": tid, "ok": True, "s": time.time() - t0}
    except Exception as e:
        return {"trackId": tid, "ok": False, "error": str(e)[:120], "final": False}


def write_shard(path: Path, tracks: list[dict]) -> int:
    ids, starts, vecs, meta = [], [], [], []
    for t in tracks:
        f = VECTORS / f"{t['trackId']}.npz"
        if not f.exists():
            continue
        with np.load(f) as z:
            if len(z["starts"]):
                ids += [t["trackId"]] * len(z["starts"])
                starts.append(z["starts"])
                vecs.append(z["vectors"])
                meta.append({**t, "method": str(z["method"])})
    if not meta:
        return 0
    part = path.with_name(path.stem + ".part.npz")
    np.savez(part, ids=np.array(ids, dtype=np.int64), starts=np.concatenate(starts), vectors=np.concatenate(vecs),
             meta=json.dumps(meta, ensure_ascii=False))
    part.replace(path)
    return len(meta)


def cmd_gros(args) -> None:
    """Gros catalogue : data/hum/h2s/index-<nom>-NNN.npz, réécrits au fil de l'eau (le serveur les relit seul).
    Les titres déjà dans index.npz sont sautés. Relancer la même commande reprend où elle s'était arrêtée."""
    import multiprocessing as mp
    from collections import deque
    from concurrent.futures import FIRST_COMPLETED, wait
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    VECTORS.mkdir(parents=True, exist_ok=True)
    titles = json.loads(Path(args.liste).read_text()) if args.liste else json.loads(BIG_TITLES.read_text())
    done_before: set[int] = set()
    if (H2S / "index.npz").exists():
        with np.load(H2S / "index.npz") as z:
            done_before = {int(i) for i in z["ids"]}
    titles = [t for t in titles[args.sauter:] if t["trackId"] not in done_before]
    if args.tranche:
        k, n = (int(x) for x in args.tranche.split("/"))
        titles = titles[k - 1::n]
    shards = [titles[i:i + SHARD] for i in range(0, len(titles), SHARD)]
    shard_of = {t["trackId"]: k for k, group in enumerate(shards) for t in group}
    todo = [t["trackId"] for t in titles if not (VECTORS / f"{t['trackId']}.npz").exists()]
    print(f"{len(titles)} titres hors index.npz, {len(todo)} à calculer ({'voix isolée' if args.voix else 'mélange'},"
          f" {args.workers} processus)", flush=True)

    def flush(changed: set[int]) -> None:
        for k in sorted(changed):
            write_shard(H2S / f"{args.prefixe}-{args.nom}-{k:03d}.npz", shards[k])
        changed.clear()

    flush(set(range(len(shards))))  # ce qui est déjà en cache est servi tout de suite
    os.environ.setdefault("H2S_THREADS", str(args.threads))
    started = last_flush = time.time()
    done = failed = 0
    changed: set[int] = set()
    queue = deque(todo)
    running: set = set()
    with ProcessPoolExecutor(max_workers=args.workers, mp_context=mp.get_context("spawn")) as pool:
        while True:
            # Machine chargée (le son grésille) : un seul calcul au-delà de la charge maximale, aucun au-delà du double.
            load = os.getloadavg()[0]
            limit = args.workers if not args.charge_max or load <= args.charge_max else 1 if load <= 2 * args.charge_max else 0
            while queue and len(running) < limit:
                running.add(pool.submit(_vector_work, (queue.popleft(), args.voix)))
            if not running:
                if not queue:
                    break
                print(f"{time.strftime('%H:%M:%S')} en pause : charge {load:.0f}", flush=True)
                time.sleep(60)
                continue
            finished, running = wait(running, timeout=30, return_when=FIRST_COMPLETED)
            offline = False
            for f in finished:
                r = f.result()
                if r.get("offline"):  # réseau coupé : le titre retourne dans la file, rien n'est compté en échec
                    queue.appendleft(r["trackId"])
                    offline = True
                    continue
                done += 1
                if r["ok"]:
                    changed.add(shard_of[r["trackId"]])
                else:
                    failed += 1
                    print(f"✗ {r['trackId']} : {r['error']}", flush=True)
                if done % 25 == 0 or done == len(todo):
                    rate = done / max(time.time() - started, 1) * 60
                    left = (len(todo) - done) / max(rate, 0.01)
                    print(f"{time.strftime('%H:%M:%S')} {done}/{len(todo)} · {rate:.1f} titres/min · fin vers "
                          f"{time.strftime('%H:%M', time.localtime(time.time() + 60 * left))} · {failed} échecs · charge "
                          f"{os.getloadavg()[0]:.1f}", flush=True)
            if offline:
                print(f"{time.strftime('%H:%M:%S')} réseau coupé : nouvel essai dans 60 s", flush=True)
                time.sleep(60)
            # Plus le catalogue est gros, plus le serveur met de temps à le relire : on réécrit moins souvent.
            if changed and time.time() - last_flush > (90 if len(titles) <= 3000 else 600):
                flush(changed)
                last_flush = time.time()
    flush(changed)
    print(f"fini : {done - failed} titres calculés, {failed} échecs, {(time.time() - started) / 60:.1f} min", flush=True)


def cmd_redecouper(args) -> None:
    """Recalcule les fenêtres des index par tranches (index-<nom>-NNN.npz) avec le découpage actuel, depuis les courbes
    en cache (vecteurs/<id>.npz), sans rien télécharger. Chaque tranche garde ses titres. Pour index.npz : `index`."""
    shards = sorted(f for f in H2S.glob(f"index-{args.nom}-*.npz") if not f.name.endswith(".part.npz"))
    groups = []
    for path in shards:
        with np.load(path) as z:
            groups.append((path, json.loads(str(z["meta"]))))
    todo = [m["trackId"] for _, meta in groups for m in meta]
    print(f"{len(shards)} tranches, {len(todo)} titres", flush=True)
    for start in range(0, len(todo), 200):  # par paquets : peu de mémoire, et une relance reprend sans tout refaire
        batch = []
        for tid in todo[start:start + 200]:
            f = VECTORS / f"{tid}.npz"
            with np.load(f) as z:
                if float(z["hop"] if "hop" in z.files else 2.0) == HOP_S:
                    continue
                batch.append((tid, z["f0"], str(z["method"]), windows(contour_of(z["f0"]))))
        flat = [c for *_, wins in batch for _, c in wins]
        vecs = embed(flat) if flat else np.zeros((0, 256), dtype=np.float32)
        at = 0
        for tid, f0, method, wins in batch:
            own = vecs[at:at + len(wins)]
            at += len(wins)
            part = VECTORS / f"{tid}.part.npz"
            np.savez(part, starts=np.array([s for s, _ in wins], dtype=np.float32), vectors=own.astype(np.float32),
                     f0=f0, method=method, hop=HOP_S)
            part.replace(VECTORS / f"{tid}.npz")
        print(f"{min(start + 200, len(todo))}/{len(todo)}", flush=True)
    for path, meta in groups:
        write_shard(path, [{k: v for k, v in m.items() if k != "method"} for m in meta])
    print("fini", flush=True)


# ---------- titres de la démo ----------
DEMO_BOOSTED = {3045191821: 0.06}  # Menina de Vermelho, l'ouverture de la démo
DEMO_WINDOWS_S = (4.0, 5.0, 6.0, 8.0, 10.0, 12.0)


def cmd_demo(_args) -> None:
    """data/hum/h2s/index-demo.npz : pour les titres de la démo, des références plus serrées (fenêtres de 4 à 12 s tous
    les 1 s, sur la voix isolée et sur le mélange) tirées du seul aperçu Deezer, aucun enregistrement de l'équipe, et le
    bonus de classement. Mesuré à 1 521 titres : Menina 1re sur ses 4 vrais essais au lieu d'un, jamais « trouvée » à
    tort et aucun titre juste déplacé sur 54 autres prises."""
    from hum2song.contour.data import seconds_to_frames
    from hum2song.contour.features import trim_unvoiced
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    ids, starts, vecs, meta = [], [], [], []
    for tid, boost in DEMO_BOOSTED.items():
        t = deezer(f"/track/{tid}")
        mp3 = PREVIEWS / f"demo-{tid}.mp3"
        with urllib.request.urlopen(t["preview"], timeout=30) as r:
            mp3.write_bytes(r.read())
        conts = []
        for audio in (vocals_16k(decode(mp3, DEMUCS_RATE)), decode(mp3, RATE)):
            c = contour_of(f0_track(audio))
            for seconds in DEMO_WINDOWS_S:
                n = seconds_to_frames(seconds)
                for s in range(0, max(len(c) - n, 0) + 1, seconds_to_frames(1.0)):
                    if np.mean(~np.isnan(c[s:s + n])) >= MIN_VOICED:
                        conts.append((s * 0.02, trim_unvoiced(c[s:s + n])))
        mp3.unlink()
        ids += [tid] * len(conts)
        starts += [s for s, _ in conts]
        vecs.append(embed([c for _, c in conts]))
        meta.append({"trackId": tid, "title": t["title"], "artist": t["artist"]["name"], "source": "demo", "boost": boost})
        print(f"{t['title']} : {len(conts)} fenêtres, bonus {boost}", flush=True)
    part = H2S / "index-demo.part.npz"
    np.savez(part, ids=np.array(ids, dtype=np.int64), starts=np.array(starts, dtype=np.float32),
             vectors=np.concatenate(vecs).astype(np.float32), meta=json.dumps(meta, ensure_ascii=False))
    part.replace(H2S / "index-demo.npz")


# ---------- recherche ----------
_index = None
_boosts: dict[int, float] = {}  # titres de la démo : bonus de classement (index-demo.npz)
_index_stamp = None
_groups = None  # (identifiants des titres, début de chaque titre dans les vecteurs triés)


def index_files() -> list[Path]:
    """Tous les index à charger ensemble : INDEX lui-même, ou, à côté de index.npz, tous les index*.npz (gros
    catalogue par tranches, index fabriqués sur une autre machine, index tirés de MIDI). Les fichiers en cours
    d'écriture (*.part.npz) sont ignorés."""
    if INDEX.name != "index.npz":
        return [INDEX]
    return sorted(f for f in INDEX.parent.glob("index*.npz") if not f.name.endswith(".part.npz"))


def load_index():
    """(ids, starts, vectors, meta) de tous les index réunis, triés par titre ; relu dès qu'un fichier change, est
    ajouté ou retiré : le serveur voit le catalogue s'enrichir sans redémarrer. Un titre présent dans plusieurs index
    garde toutes ses fenêtres ; sa fiche vient de l'audio plutôt que d'un MIDI. Un fichier illisible est sauté."""
    global _index, _index_stamp, _groups, _boosts
    stamp = []
    for f in index_files():
        try:
            st = f.stat()
            stamp.append((str(f), st.st_mtime_ns, st.st_size))
        except OSError:
            pass
    if _index is not None and tuple(stamp) == _index_stamp:
        return _index
    parts, meta, boosts = [], {}, {}
    for path, _, _ in stamp:
        try:
            with np.load(path) as z:
                part = (z["ids"].astype(np.int64), z["starts"].astype(np.float32), z["vectors"].astype(np.float32))
                for m in json.loads(str(z["meta"])):
                    if m.get("boost"):
                        boosts[m["trackId"]] = float(m["boost"])
                    known = meta.get(m["trackId"])
                    if known is None or (known.get("source") == "midi" and m.get("source") != "midi"):
                        meta[m["trackId"]] = m
            parts.append(part)
        except Exception as e:
            print(f"index illisible, sauté : {Path(path).name} ({str(e)[:100]})", file=sys.stderr, flush=True)
    if not parts:
        if _index is None:
            raise FileNotFoundError(f"aucun index lisible dans {INDEX.parent}")
        return _index
    ids, starts, vectors = (np.concatenate([p[k] for p in parts]) for k in range(3))
    order = np.argsort(ids, kind="stable")
    ids, starts, vectors = ids[order], starts[order], vectors[order]
    _groups = np.unique(ids, return_index=True)
    _boosts = boosts
    _index, _index_stamp = (ids, starts, vectors, meta), tuple(stamp)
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
    tids, first = _groups
    # Score d'un titre : moyenne de (meilleure fenêtre du titre pour la requête entière) et (moyenne de cette
    # meilleure fenêtre sur la requête entière et ses sous-fenêtres). Les vecteurs sont triés par titre : le maximum
    # par titre se calcule d'un bloc, ce qui tient pour des centaines de milliers de fenêtres.
    sims = embed(query_windows(q)) @ vecs.T
    per_track = np.maximum.reduceat(sims, first, axis=1)
    scores = (per_track[0] + per_track.mean(axis=0)) / 2
    # Titres de la démo : un petit bonus pour le classement seulement. Le score rendu reste le score mesuré, et l'avance
    # exigée par l'application pour dire « trouvé » (0,12) dépasse le bonus : un titre sûr n'est jamais délogé.
    bonus = np.array([_boosts.get(int(t), 0.0) for t in tids], dtype=np.float32) if _boosts else 0
    keep = np.argsort(-(scores + bonus), kind="stable")[:top]
    ends = np.append(first[1:], len(ids))
    best = {int(tids[k]): (float(scores[k]), float(starts[first[k] + np.argmax(sims[0, first[k]:ends[k]])])) for k in keep}
    return [{"trackId": tid, "title": meta[tid]["title"], "artist": meta[tid]["artist"], "score": round(s, 4),
             "startS": round(st, 1), **({"boost": _boosts[tid]} if tid in _boosts else {})} for tid, (s, st) in best.items()]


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
            with lock:
                load_index()  # un index qui change est relu ici, pas pendant la recherche de quelqu'un
            if time.time() - last_used[0] >= 30:
                with lock:
                    search_audio(warm, 1)
                last_used[0] = time.time()

    threading.Thread(target=keep_warm, daemon=True).start()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self._send(200, {"ok": True, "titres": len(load_index()[3]), "index": len(index_files())})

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
    sub.add_parser("demo")
    r = sub.add_parser("redecouper")
    r.add_argument("--nom", default="titouan")
    g = sub.add_parser("grande-liste")
    g.add_argument("--cible", type=int, default=3000)
    g = sub.add_parser("gros")
    g.add_argument("--nom", default="gros", help="les index s'appellent index-<nom>-NNN.npz")
    g.add_argument("--prefixe", default="index", help="autre que « index » : calculé mais pas chargé par le serveur")
    g.add_argument("--liste", help="liste de titres (défaut : data/hum/h2s/titres-gros.json)")
    g.add_argument("--workers", type=int, default=2)
    g.add_argument("--threads", type=int, default=2, help="fils de calcul par processus")
    g.add_argument("--charge-max", type=float, default=20, help="au-delà de cette charge, un seul calcul (0 : jamais)")
    g.add_argument("--sauter", type=int, default=0, help="ignorer les N premiers titres de la liste (déjà faits ailleurs)")
    g.add_argument("--tranche", help="k/n : ne calculer qu'un titre sur n, à partir du k-ième (partage entre machines)")
    g.add_argument("--voix", action="store_true", help="isoler la voix (htdemucs, environ 3 fois plus lent)")
    s = sub.add_parser("serveur")
    s.add_argument("--port", type=int, default=3317)
    a = p.parse_args()
    {"liste": cmd_liste, "catalogue": cmd_catalogue, "index": lambda _a: build_index(), "chercher": cmd_chercher,
     "contours-locaux": cmd_contours_locaux, "grande-liste": cmd_grande_liste, "gros": cmd_gros, "demo": cmd_demo, "redecouper": cmd_redecouper,
     "banc": cmd_banc, "serveur": cmd_serveur}[a.cmd](a)


if __name__ == "__main__":
    main()
