# Étape 6 (projeté ML) : embedding audio CLAP (laion/clap-htsat-unfused) du titre phare de chaque artiste.
# Deux sons proches à l'oreille (metal et rock, jazz et soul) ont des vecteurs proches, même si Deezer ne les relie pas.
# Lit data/map/map.json et data/map/previews/<trackId>.mp3, écrit data/map/cache/clap.json { "<trackId>": [512 nombres] }
# et data/map/cache/clap-genres.json (l'embedding texte de chaque genre).
# Reprend là où il s'est arrêté. Il faut un Python avec torch, transformers et librosa (celui des maquettes, sur le K8 :
# ~/projets/deezer/.venv). Usage depuis track1/ : ~/projets/deezer/.venv/bin/python scripts/map/clap_embed.py
import json, os, sys, time
import numpy as np, librosa, torch
from transformers import ClapModel, ClapProcessor

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'data', 'map')
OUT = os.path.join(DATA, 'cache', 'clap.json')
THREADS = int(os.environ.get('CLAP_THREADS', '8'))
BATCH, SR, WINDOW = 16, 48000, 10  # une fenêtre de 10 s au milieu de l'extrait

torch.set_num_threads(THREADS)
nodes = json.load(open(os.path.join(DATA, 'map.json')))['nodes']
done = json.load(open(OUT)) if os.path.exists(OUT) else {}
todo = [str(n['tid']) for n in nodes if n['tid'] and str(n['tid']) not in done
        and os.path.exists(os.path.join(DATA, 'previews', f"{n['tid']}.mp3"))]
todo = list(dict.fromkeys(todo))
print(f'clap : {len(done)} déjà calculés, {len(todo)} à faire', flush=True)
model = ClapModel.from_pretrained('laion/clap-htsat-unfused').eval()
proc = ClapProcessor.from_pretrained('laion/clap-htsat-unfused')

def window(tid):
    try:
        y, _ = librosa.load(os.path.join(DATA, 'previews', f'{tid}.mp3'), sr=SR, mono=True)
    except Exception as e:  # extrait illisible : signalé et sauté
        print(f'  {tid} illisible : {e}', flush=True)
        return None
    n = WINDOW * SR
    start = max(0, (len(y) - n) // 2)
    return y[start:start + n] if len(y) else None

start = time.time()
for k in range(0, len(todo), BATCH):
    ids, clips = [], []
    for tid in todo[k:k + BATCH]:
        y = window(tid)
        if y is not None and len(y) > SR:
            ids.append(tid); clips.append(y)
    if not clips:
        continue
    with torch.no_grad():
        e = model.get_audio_features(**proc(audio=clips, sampling_rate=SR, return_tensors='pt'))
    e = e if torch.is_tensor(e) else e.pooler_output
    e = torch.nn.functional.normalize(e, dim=-1).numpy()
    for tid, v in zip(ids, e):
        done[tid] = [round(float(x), 5) for x in v]
    if (k // BATCH) % 10 == 0 or k + BATCH >= len(todo):
        json.dump(done, open(OUT, 'w'))
        rate = (k + BATCH) / max(1e-6, time.time() - start)
        print(f'clap : {min(k + BATCH, len(todo))}/{len(todo)} ({rate:.1f} titres/s)', flush=True)
json.dump(done, open(OUT, 'w'))
print(f'clap : fini, {len(done)} vecteurs', flush=True)

# Embedding texte de chaque genre, dans le même espace que l'audio (CLAP aligne son et texte) : il place les
# continents les uns par rapport aux autres (metal près du rock, jazz près de la soul), voir project.py.
PROMPTS = {
    'Afro': 'afrobeats', 'Alternative': 'alternative indie rock', 'Ambient': 'ambient', 'Blues': 'blues',
    'Chanson française': 'french chanson', 'Classique': 'classical', 'Country': 'country', 'Dance': 'dance',
    'Electro': 'electronic', 'Films': 'film score soundtrack', 'Folk': 'folk', 'Jazz': 'jazz', 'K-pop': 'k-pop',
    'Latino': 'latin reggaeton', 'Metal': 'heavy metal', 'Pop': 'pop', 'R&B': 'r&b', 'Rap': 'hip hop rap',
    'Reggae': 'reggae', 'Rock': 'rock', 'Soul & Funk': 'soul funk',
}
genres = json.load(open(os.path.join(DATA, 'map.json')))['genres']
texts = [f"{PROMPTS.get(g, g)} music" for g in genres]
with torch.no_grad():
    t = model.get_text_features(**proc(text=texts, return_tensors='pt', padding=True))
t = t if torch.is_tensor(t) else t.pooler_output
t = torch.nn.functional.normalize(t, dim=-1).numpy()
json.dump({g: [round(float(x), 5) for x in v] for g, v in zip(genres, t)}, open(os.path.join(DATA, 'cache', 'clap-genres.json'), 'w'))
print(f'clap : {len(genres)} genres en texte', flush=True)
