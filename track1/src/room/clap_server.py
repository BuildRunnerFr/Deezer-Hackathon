# L'écoute de la salle (lot collectif, ticket #7, maquette 6 « l'alchimie ») : un petit service HTTP local
# qui calcule les embeddings CLAP (vecteurs de 512 nombres qui résument un son ou une phrase, dans le même espace)
# avec le modèle ouvert laion/clap-htsat-unfused, sur processeur.
#
# Lancement, depuis track1/ (le modèle est dans ~/.cache/huggingface, il se charge en 4 s environ) :
#   /home/nicolas/projets/deezer/.venv/bin/python src/room/clap_server.py
# En arrière-plan, sans le lier au terminal :
#   setsid nohup /home/nicolas/projets/deezer/.venv/bin/python src/room/clap_server.py > ../data/room/clap.log 2>&1 < /dev/null &
# Port : CLAP_PORT, 3297 par défaut. Écoute sur 127.0.0.1 seulement. Dépendances : torch, transformers, librosa,
# soundfile (bibliothèque standard pour le reste). Le serveur Node (src/room/clap.ts) garde les vecteurs dans
# data/room/clap.json : le jour de la démo, la salle les rejoue sans ce service.
#
# Routes :
#   GET  /health                                  → {ok: true, model}
#   POST /tracks {tracks: [{id, preview}]}        → {vectors: {"<id>": [512 nombres]}}  (extrait illisible : absent)
#   POST /words  {words: {"<id>": "<prompt>"}}    → {vectors: {"<id>": [512 nombres]}}
import json
import os
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# Hors ligne : le modèle est déjà dans ~/.cache/huggingface, aucun appel au Hub (la démo tourne sans réseau).
os.environ.setdefault('HF_HUB_OFFLINE', '1')

import librosa
import numpy as np
import torch
from transformers import ClapModel, ClapProcessor

MODEL = 'laion/clap-htsat-unfused'
PORT = int(os.environ.get('CLAP_PORT', '3297'))
SR = 48000  # CLAP attend du 48 kHz
WINDOW = 10 * SR  # trois fenêtres de 10 s, comme la maquette
MAX_TRACKS = 200
MAX_WORDS = 64
MAX_BODY = 512 * 1024
MAX_PREVIEW_BYTES = 4 * 1024 * 1024
BATCH = 8  # titres par passe du modèle (24 fenêtres)

# 12 fils au plus : la machine en a 16 et des runners de CI tournent à côté, on leur en laisse.
torch.set_num_threads(min(12, int(os.environ.get('CLAP_THREADS', '8'))))

t0 = time.time()
model = ClapModel.from_pretrained(MODEL).eval()
processor = ClapProcessor.from_pretrained(MODEL)
infer_lock = threading.Lock()  # une passe du modèle à la fois : deux passes en parallèle se disputeraient les fils
downloads = ThreadPoolExecutor(max_workers=8)
print(f'CLAP chargé en {time.time() - t0:.1f} s', flush=True)


def log(message):
    print(time.strftime('%H:%M:%S'), message, flush=True)


def allowed_preview(url):
    """Seuls les extraits de Deezer (https, *.dzcdn.net ou *.deezer.com) sont téléchargés."""
    try:
        u = urllib.parse.urlparse(url)
    except ValueError:
        return False
    host = (u.hostname or '').lower()
    return u.scheme == 'https' and (host.endswith('.dzcdn.net') or host.endswith('.deezer.com'))


def load_preview(url):
    """Télécharge et décode un extrait en mono 48 kHz ; None s'il est illisible."""
    if not allowed_preview(url):
        return None
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'salle-clap/1.0'})
        with urllib.request.urlopen(req, timeout=10) as r:
            data = r.read(MAX_PREVIEW_BYTES + 1)
        if not data or len(data) > MAX_PREVIEW_BYTES:
            return None
        # libsndfile ne reconnaît pas le MP3 depuis la mémoire : on passe par un fichier temporaire.
        with tempfile.NamedTemporaryFile(suffix='.mp3') as f:
            f.write(data)
            f.flush()
            y, _ = librosa.load(f.name, sr=SR, mono=True)
        return y if len(y) >= SR else None  # moins d'une seconde : rien à écouter
    except Exception as e:  # noqa: BLE001 : un extrait illisible est ignoré, pas fatal
        log(f'extrait illisible : {type(e).__name__} {e}')
        return None


def windows(y):
    segs = [y[k * WINDOW:(k + 1) * WINDOW] for k in range(3) if len(y) >= (k + 1) * WINDOW]
    return segs or [y]


def features(out):
    return out if torch.is_tensor(out) else out.pooler_output


def embed_audio(items):
    """items : [(id, signal)] → {id: vecteur}. Chaque fenêtre est normalisée, puis on fait la moyenne, renormalisée."""
    result = {}
    for start in range(0, len(items), BATCH):
        chunk = items[start:start + BATCH]
        segs, owners = [], []
        for tid, y in chunk:
            for s in windows(y):
                segs.append(s)
                owners.append(tid)
        with infer_lock, torch.no_grad():
            e = features(model.get_audio_features(**processor(audio=segs, sampling_rate=SR, return_tensors='pt')))
        e = torch.nn.functional.normalize(e, dim=-1).numpy()
        for tid, _ in chunk:
            v = e[[i for i, o in enumerate(owners) if o == tid]].mean(0)
            result[tid] = (v / np.linalg.norm(v)).round(6).tolist()
    return result


def embed_text(words):
    ids = list(words)
    with infer_lock, torch.no_grad():
        e = features(model.get_text_features(**processor(text=[words[i] for i in ids], return_tensors='pt', padding=True)))
    e = torch.nn.functional.normalize(e, dim=-1).numpy()
    return {i: e[k].round(6).tolist() for k, i in enumerate(ids)}


class Handler(BaseHTTPRequestHandler):
    server_version = 'salle-clap/1.0'

    def log_message(self, *args):  # pas une ligne par requête
        pass

    def send(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            return self.send(200, {'ok': True, 'model': MODEL})
        self.send(404, {'error': 'introuvable'})

    def read_json(self):
        if not (self.headers.get('Content-Type') or '').startswith('application/json'):
            return None
        n = int(self.headers.get('Content-Length') or 0)
        if n <= 0 or n > MAX_BODY:
            return None
        try:
            return json.loads(self.rfile.read(n))
        except ValueError:
            return None

    def do_POST(self):
        body = self.read_json()
        if not isinstance(body, dict):
            return self.send(400, {'error': 'JSON attendu'})
        try:
            if self.path == '/tracks':
                return self.tracks(body)
            if self.path == '/words':
                return self.words(body)
        except Exception as e:  # noqa: BLE001
            log(f'erreur {self.path} : {type(e).__name__} {e}')
            return self.send(500, {'error': 'calcul impossible'})
        self.send(404, {'error': 'introuvable'})

    def tracks(self, body):
        raw = body.get('tracks')
        if not isinstance(raw, list) or len(raw) > MAX_TRACKS:
            return self.send(400, {'error': f'tracks : liste de {MAX_TRACKS} titres au plus'})
        wanted = {}
        for t in raw:
            if isinstance(t, dict) and isinstance(t.get('id'), int) and isinstance(t.get('preview'), str):
                wanted[str(t['id'])] = t['preview']
        t0 = time.time()
        signals = list(downloads.map(load_preview, wanted.values()))
        items = [(tid, y) for tid, y in zip(wanted, signals) if y is not None]
        t1 = time.time()
        vectors = embed_audio(items) if items else {}
        log(f'/tracks : {len(vectors)}/{len(wanted)} titres, téléchargement {t1 - t0:.1f} s, calcul {time.time() - t1:.1f} s')
        self.send(200, {'vectors': vectors})

    def words(self, body):
        raw = body.get('words')
        if not isinstance(raw, dict) or not raw or len(raw) > MAX_WORDS:
            return self.send(400, {'error': f'words : de 1 à {MAX_WORDS} mots'})
        words = {str(k): v[:200] for k, v in raw.items() if isinstance(v, str) and v.strip()}
        self.send(200, {'vectors': embed_text(words) if words else {}})


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    server.daemon_threads = True
    log(f'écoute sur http://127.0.0.1:{PORT}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
