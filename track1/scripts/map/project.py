# Étape 7 (projeté ML) : positions 2D de chaque artiste à partir de ses vecteurs.
# 1. Vecteur de départ : embedding audio CLAP de son titre phare (clap_embed.py), et, s'il existe, l'embedding
#    du dataset (data/embeddings/vectors.json, lot embeddings #14), chaque bloc normalisé.
# 2. Lissage sur le graphe des « similaires » Deezer (deux passes : un artiste se mélange à la moyenne de ses voisins),
#    ce qui garde ensemble ce que Deezer relie ; un artiste sans extrait prend la moyenne de ses voisins.
# 3. Place de chaque genre par MDS sur ses vecteurs (audio moyen + texte CLAP du genre), puis t-SNE
#    (distance cosinus) qui part de ces places : l'agencement des continents suit le sens, le détail suit le son.
# Lit data/map/map.json et data/map/cache/clap.json, écrit data/map/cache/projection.json { "<artistId>": [x, y] }.
# Usage depuis track1/ : ~/projets/deezer/.venv/bin/python scripts/map/project.py
import json, os
import numpy as np
from sklearn.manifold import TSNE
from sklearn.decomposition import PCA
from sklearn.manifold import MDS

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'data', 'map')
VECTORS = os.environ.get('EMBEDDINGS_FILE') or os.path.join(DATA, '..', 'embeddings', 'vectors.json')
ALPHA, PASSES = 0.5, 2  # part gardée de son propre vecteur à chaque passe de lissage
TEXT_WEIGHT = float(os.environ.get('MAP_TEXT', '0.7'))  # part de l'embedding texte du genre dans la place du continent
EXAGGERATION = float(os.environ.get('MAP_EXAG', '12'))  # exagération du début du t-SNE (plus bas : les genres bougent moins)
LOCAL_SPREAD = 0.15  # étalement de départ des artistes autour de la place de leur genre

m = json.load(open(os.path.join(DATA, 'map.json')))
nodes, links, genres = m['nodes'], m['links'], m['genres']
n = len(nodes)
clap = json.load(open(os.path.join(DATA, 'cache', 'clap.json')))
blocks = [('clap', clap)]
if os.path.exists(VECTORS):
    blocks.append(('dataset', json.load(open(VECTORS))['vectors']))

def block_matrix(vectors):
    dim = len(next(iter(vectors.values())))
    X, has = np.zeros((n, dim)), np.zeros(n, bool)
    for i, nd in enumerate(nodes):
        v = vectors.get(str(nd['tid']))
        if v is not None:
            X[i] = np.asarray(v) / (np.linalg.norm(v) or 1); has[i] = True
    return X, has

parts, known = [], np.zeros(n, bool)
for name, vec in blocks:
    X, has = block_matrix(vec)
    parts.append(X); known |= has
    print(f'projection : bloc {name}, {has.sum()} artistes sur {n}', flush=True)
X = np.hstack(parts)

nbrs = [[] for _ in range(n)]
for a, b in links:
    nbrs[a].append(b); nbrs[b].append(a)
# un artiste sans vecteur prend la moyenne de ses voisins qui en ont un (répété pour remplir de proche en proche)
for _ in range(4):
    for i in np.where(~known)[0]:
        k = [j for j in nbrs[i] if known[j]]
        if k:
            X[i] = X[k].mean(0); known[i] = True
# dernier repli : la moyenne des artistes de son genre (genre tiré des radios Deezer, voir layout.mjs)
G = np.array([nd['g'] for nd in nodes])
for gi in np.unique(G):
    have = known & (G == gi)
    if have.any():
        X[~known & (G == gi)] = X[have].mean(0)
for _ in range(PASSES):
    Y = X.copy()
    for i in range(n):
        if nbrs[i]:
            Y[i] = ALPHA * X[i] + (1 - ALPHA) * X[nbrs[i]].mean(0)
    X = Y
X = X / (np.linalg.norm(X, axis=1, keepdims=True) + 1e-9)
print(f'projection : {known.sum()} artistes placés par leurs vecteurs ou ceux de leurs voisins, {n - known.sum()} par leur genre', flush=True)

# Plan global : t-SNE garde les voisinages mais place les groupes au hasard les uns par rapport aux autres.
# On fixe donc d'abord la place de chaque genre : son vecteur = moyenne audio de ses artistes + embedding texte CLAP
# du genre (même espace), puis MDS en 2D sur la distance cosinus. Le t-SNE part de ces places (départ informé,
# Kobak et Berens 2019), ce qui garde l'agencement global (metal près du rock) et affine le détail.
GENRES_FILE = os.path.join(DATA, 'cache', 'clap-genres.json')
gids = [gi for gi in range(len(genres)) if (G == gi).any()]
gv = []
for gi in gids:
    a = X[G == gi].mean(0); a = a / (np.linalg.norm(a) or 1)
    if os.path.exists(GENRES_FILE):
        t = np.asarray(json.load(open(GENRES_FILE))[genres[gi]])
        t = np.tile(t, len(blocks))[:X.shape[1]]  # même dimension que X (bloc CLAP en tête)
        a = TEXT_WEIGHT * t / np.linalg.norm(t) + (1 - TEXT_WEIGHT) * a
    gv.append(a / np.linalg.norm(a))
gv = np.array(gv)
D = np.clip(1 - gv @ gv.T, 0, None); np.fill_diagonal(D, 0)
gpos = MDS(n_components=2, dissimilarity='precomputed', random_state=7, n_init=8, normalized_stress='auto').fit_transform(D)
gpos = gpos / np.std(gpos)
at = {gi: gpos[k] for k, gi in enumerate(gids)}
for g in ['Metal', 'Rock', 'Reggae']:
    if g in genres and genres.index(g) in at:
        p0 = at[genres.index(g)]
        print(f'  plan des genres, {g} : voisins', ', '.join(genres[h] for _, h in sorted((np.linalg.norm(p0 - q), h) for h, q in at.items() if genres[h] != g)[:3]), flush=True)
local = PCA(n_components=2, random_state=7).fit_transform(X)
local = local / np.std(local) * LOCAL_SPREAD
init = np.array([at[G[i]] for i in range(n)]) + local
init = init / np.std(init[:, 0]) * 1e-4
P = TSNE(n_components=2, metric='cosine', perplexity=40, init=init, random_state=7, max_iter=1500,
         early_exaggeration=EXAGGERATION).fit_transform(X)

# contrôle de cohérence : genre le plus proche de chaque genre (distance entre centres)
cent = {g: P[G == gi].mean(0) for gi, g in enumerate(genres) if (G == gi).any()}
for g in ['Metal', 'Rock', 'Jazz', 'Rap', 'Classique', 'Latino', 'Electro', 'Reggae']:
    if g in cent:
        near = sorted((np.linalg.norm(cent[g] - c), h) for h, c in cent.items() if h != g)[:3]
        print(f'  {g} : voisins {", ".join(h for _, h in near)}', flush=True)
# part des 10 plus proches voisins 2D de chaque artiste qui sont de son genre (cohésion des continents)
from sklearn.neighbors import NearestNeighbors
_, I = NearestNeighbors(n_neighbors=11).fit(P).kneighbors(P)
print(f'  cohésion : {np.mean(G[I[:, 1:]] == G[:, None]):.0%} des voisins 2D sont du même genre', flush=True)
json.dump({str(nd['id']): [round(float(x), 3), round(float(y), 3)] for nd, (x, y) in zip(nodes, P)},
          open(os.path.join(DATA, 'cache', 'projection.json'), 'w'))
print('projection : écrite', flush=True)
