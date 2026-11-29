"""Index des thèmes, pour « fais-moi une playlist Ghibli / Disney / années 80 » (lot voix, ticket #15).

Le dataset du hackathon contient un million de playlists Deezer avec leur titre. Pour chaque mot, suite de deux à quatre
mots présente dans au moins 15 titres, on garde les 40 titres de musique qui reviennent le plus dans ces playlists, en
écartant ceux qui sont partout (les tubes du moment ne disent rien d'un thème).

Lancement, depuis la racine du dépôt (une minute environ, 4 Go de mémoire au plus) :
    UV_NO_SYNC=1 uv run --project track2 python -I track1/src/voice/themes.py [dataset] [sortie]

Sortie : data/voix/themes.json (hors git : données Deezer, réservées au hackathon).
    { "playlists": 1000000, "keys": { "ghibli": [128, [[indice du titre, nombre de playlists], …]] },
      "alias": { "annee 80": "annees 80" }, "artists": ["jul", …], "tracks": [[titre, artiste], …] }
- « alias » : le singulier (forme canonique, voir `canon`) vers la clé affichée. « dessin anime » et « dessins animes »
  sont un seul thème : leurs playlists sont mises en commun. themes.ts applique la même règle (`canonTheme`).
- « artists » : les noms (repliés) des artistes les plus présents. Une demande qui est un nom d'artiste ne doit pas
  tomber sur un morceau de ce nom (« Daft Punk » n'est pas le thème « punk ») : la recherche Deezer fait mieux.
"""
import glob, json, os, sys, unicodedata, re
from collections import Counter, defaultdict
import polars as pl

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
DATASET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'dataset')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'voix', 'themes.json')
# 15 playlists suffisent pour une franchise (« pokemon » : 23 titres, « hunter x hunter » : 17) ; MIN_COUNT : un titre
# doit revenir dans 3 playlists du thème au moins ; WORDS : seuls les premiers mots d'un titre portent le thème.
MIN_PLAYLISTS, TOP, MIN_COUNT, PARTS, WORDS, ARTISTS = 15, 40, 3, 16, 8, 6000
BIG_ARTIST = 10_000  # couples playlist-titre : Adele en a 74 000, le groupe « Latino » 2 000
NOT_ARTISTS = {'europe', 'debut de soiree', 'chicago'}  # lieux et moments qui sont aussi des noms de groupes
STOP = set('playlist playlists ma mes mon my the of a an and et de des du la le les l d un une pour en au aux to for in on à a mix best new top vol n no me moi i'.split())


def fold(text: str) -> str:
    flat = unicodedata.normalize('NFD', text or '')
    flat = ''.join(c for c in flat if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', ' ', flat).strip()


def canon_word(w: str) -> str:
    """Le singulier approximatif d'un mot replié : « animes » → « anime », « jeux » → « jeu ». Même règle dans themes.ts."""
    if len(w) > 3 and w.endswith('s') and not w.endswith('ss') and not w[-2].isdigit(): return w[:-1]
    if len(w) > 3 and w.endswith('eux'): return w[:-1]
    return w


def keys_of(title: str) -> dict[str, str]:
    """Les clés d'un titre de playlist : {forme canonique: forme écrite}."""
    words = fold(title).split()[:WORDS]
    out: dict[str, str] = {}
    def add(part: list[str]) -> None: out[' '.join(canon_word(w) for w in part)] = ' '.join(part)
    for w in words:
        # Deux lettres : « bo », « dj », « uk ». Les mots outils n'ont pas de clé seuls.
        if w not in STOP and (len(w) >= 2): add([w])
    for i in range(len(words) - 1):
        a, b = words[i], words[i + 1]
        if not (a in STOP and b in STOP): add([a, b])
    for n in (3, 4):
        for i in range(len(words) - n + 1):
            part = words[i:i + n]
            # « roi lion », « reine des neiges », « hunter x hunter », « fete de la musique » : pas de mot outil aux bords.
            if part[0] not in STOP and part[-1] not in STOP: add(part)
    return out


def collect(lazy: pl.LazyFrame) -> pl.DataFrame:
    try: return lazy.collect(engine='streaming')
    except TypeError: return lazy.collect(streaming=True)


def short_title(title: str) -> str:
    """Le titre sans version ni invité : « Thriller (2008 Remaster) », « Thriller - Single Version » → « thriller »."""
    t = re.sub(r'\s*[(\[].*$', '', title or '')
    t = re.sub(r'\s+-\s+.*$', '', t)
    t = re.sub(r'\s+(feat|ft)\.?\s.*$', '', t, flags=re.I)
    return fold(t) or fold(title)


def main() -> None:
    tracks = pl.read_parquet(sorted(glob.glob(os.path.join(DATASET, 'tracks', '*.parquet'))), columns=['song_id', 'song_title', 'artist_name']).with_row_index('tid')
    files = sorted(glob.glob(os.path.join(DATASET, 'playlists', 'train', '*part*.parquet')))
    playlists = pl.scan_parquet(files).select('title', 'tracks').with_row_index('pid')
    titles = collect(playlists.select('pid', 'title'))
    total = titles.height
    print(f'{total} playlists, {tracks.height} titres', flush=True)

    # Deux passes sur les titres plutôt que garder un million d'ensembles de clés en mémoire.
    count: Counter = Counter()
    for t in titles['title'].to_list(): count.update(keys_of(t or '').keys())
    kept = sorted(k for k, n in count.items() if n >= MIN_PLAYLISTS)
    kid = {k: i for i, k in enumerate(kept)}
    del count
    print(f'{len(kept)} thèmes dans au moins {MIN_PLAYLISTS} titres de playlists', flush=True)
    pids, kids, surface = [], [], defaultdict(Counter)
    for pid, t in zip(titles['pid'].to_list(), titles['title'].to_list()):
        for k, written in keys_of(t or '').items():
            if k in kid: pids.append(pid); kids.append(kid[k]); surface[k][written] += 1
    pk = pl.DataFrame({'pid': pids, 'kid': kids}, schema={'pid': pl.UInt32, 'kid': pl.UInt32})
    sizes_list = pk.group_by('kid').len().sort('kid')
    size_of = dict(zip(sizes_list['kid'].to_list(), sizes_list['len'].to_list()))
    del pids, kids, titles
    # La clé affichée : une forme que les gens écrivent vraiment.
    # À peu près autant écrit au pluriel qu'au singulier : le pluriel, plus juste à l'oral (« années 80 », « dessins animés »).
    def display(forms: Counter) -> str:
        top = forms.most_common(1)[0][1]
        return max((f for f, n in forms.items() if n * 2 >= top), key=lambda f: (len(f), forms[f]))
    shown = {k: display(surface[k]) for k in kept}
    del surface

    # Fichier par fichier : déplier les 66 millions d'identifiants (texte) d'un coup montait à 8 Go de mémoire.
    ids = tracks.lazy().select('tid', 'song_id')
    chunks, offset = [], 0
    for path in files:
        part = pl.scan_parquet(path).select('tracks').with_row_index('pid', offset=offset)
        chunks.append(collect(part.explode('tracks').join(ids, left_on='tracks', right_on='song_id').select(pl.col('pid').cast(pl.UInt32), 'tid').unique()))
        offset += pl.scan_parquet(path).select(pl.len()).collect().item()
    pt = pl.concat(chunks)  # un titre compte une fois par playlist (une playlist est dans un seul fichier)
    del chunks
    assert offset == total, (offset, total)
    everywhere = pt.group_by('tid').len().rename({'len': 'g'})
    print(f'{pt.height} couples playlist-titre', flush=True)

    best = []
    for part in range(PARTS):
        pairs = pk.filter(pl.col('kid') % PARTS == part).join(pt, on='pid').group_by('kid', 'tid').len().filter(pl.col('len') >= MIN_COUNT)
        best.append(pairs)
        print(f'  part {part + 1}/{PARTS} : {pairs.height} couples thème-titre', flush=True)
    del pk
    pairs = pl.concat(best).join(everywhere, on='tid')
    sizes = pl.DataFrame({'kid': list(size_of.keys()), 'n': list(size_of.values())}, schema={'kid': pl.UInt32, 'n': pl.UInt32})
    # Spécificité : combien de fois plus souvent dans les playlists du thème que dans l'ensemble. Sous 2, le titre est juste populaire.
    pairs = pairs.join(sizes, on='kid').with_columns(lift=(pl.col('len') / pl.col('n')) / (pl.col('g') / total)).filter(pl.col('lift') >= 2)
    pairs = pairs.with_columns(score=pl.col('len') * pl.col('lift').log()).sort('score', descending=True).group_by('kid', maintain_order=True).head(TOP * 2)

    # Même chanson en plusieurs versions (remaster, live, « feat. », reprise) : une seule place par thème, la mieux classée.
    meta_all = tracks.filter(pl.col('tid').is_in(pairs['tid'].unique().implode())).select('tid', 'song_title', 'artist_name')
    shorts = pl.DataFrame({'tid': meta_all['tid'], 'short': [short_title(t) for t in meta_all['song_title'].to_list()]})
    pairs = pairs.join(shorts, on='tid').sort('score', descending=True).unique(['kid', 'short'], keep='first', maintain_order=True)
    pairs = pairs.sort('score', descending=True).group_by('kid', maintain_order=True).head(TOP)

    used = sorted(set(pairs['tid'].to_list()))
    local = {t: i for i, t in enumerate(used)}
    meta = tracks.filter(pl.col('tid').is_in(used)).sort('tid')
    out_tracks = [[t or '', a or ''] for t, a in zip(meta['song_title'].to_list(), meta['artist_name'].to_list())]
    rows: dict[str, list] = {}
    for k, t, c in zip(pairs['kid'].to_list(), pairs['tid'].to_list(), pairs['len'].to_list()):
        rows.setdefault(kept[k], [size_of[k], []])[1].append([local[t], c])

    # Les artistes les plus présents dans les playlists (par nombre de couples playlist-titre).
    presence = (everywhere.join(tracks.select('tid', 'artist_name'), on='tid').group_by('artist_name').agg(pl.col('g').sum()).sort('g', descending=True).head(ARTISTS * 2))
    artists: list[str] = []
    weight: dict[str, int] = {}
    for name, g in zip(presence['artist_name'].to_list(), presence['g'].to_list()):
        f = fold(name)
        if len(f) >= 3 and f not in weight:
            weight[f] = g
            # Seuls les artistes vraiment écoutés gardent leur nom hors des thèmes (« les annees 90 » est aussi une compilation).
            if g >= BIG_ARTIST / 4: artists.append(f)
        if len(artists) >= ARTISTS: break

    keys: dict[str, list] = {}
    alias: dict[str, str] = {}
    dropped = []
    for k, (n, items) in rows.items():
        if len(items) < 5: continue
        name = shown[k]
        # Le nom d'un artiste très écouté dont les playlists ne sont pas faites de ses titres (« queen » : la BO de Queen
        # of the Damned, « beatles » : des berceuses) : la clé trompe, la recherche Deezer donnera ses vrais titres. Les
        # petits artistes au nom commun (« Latino », « Django », « Zombies ») ne comptent pas : le thème l'emporte.
        big = max(weight.get(name, 0), weight.get(f'the {name}', 0))
        if big >= BIG_ARTIST and name not in NOT_ARTISTS:
            mine = sum(1 for i, _ in items if fold(out_tracks[i][1]) in (name, f'the {name}'))
            if mine < len(items) * 0.3: dropped.append(name); continue
        keys[name] = [n, items]
        if k != name: alias[k] = name
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    # Fichier temporaire puis renommage : un serveur qui démarre pendant l'écriture ne lit jamais un JSON tronqué.
    with open(OUT + '.tmp', 'w', encoding='utf-8') as f:
        json.dump({'playlists': total, 'keys': keys, 'alias': alias, 'artists': artists, 'tracks': out_tracks}, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(OUT + '.tmp', OUT)
    print(f'{len(keys)} thèmes, {len(out_tracks)} titres → {OUT} ({os.path.getsize(OUT) / 1e6:.1f} Mo) ; {len(dropped)} noms d\'artistes écartés : {", ".join(dropped)}')
    for k in ['ghibli', 'disney', 'star wars', 'naruto', 'annees 80']:
        if k in keys: print(f'  {k} ({keys[k][0]} playlists) :', ' · '.join(f'{out_tracks[i][0][:26]} ({out_tracks[i][1][:16]}, {c})' for i, c in keys[k][1][:7]))


main()
