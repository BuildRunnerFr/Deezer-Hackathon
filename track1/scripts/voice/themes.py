"""Index des thèmes, pour « fais-moi une playlist Ghibli / Disney / années 80 » (lot voix, ticket #15).

Le dataset du hackathon contient un million de playlists Deezer avec leur titre. Pour chaque mot ou paire de mots
présent dans au moins 30 titres, on garde les 40 titres de musique qui reviennent le plus dans ces playlists, en
écartant ceux qui sont partout (les tubes du moment ne disent rien d'un thème).

Lancement, depuis la racine du dépôt (une à deux minutes, 6 Go de mémoire au plus) :
    uv run --project track2 python -I track1/scripts/voice/themes.py

Sortie : data/voix/themes.json (hors git : données Deezer, réservées au hackathon).
    { "playlists": 1000000, "keys": { "ghibli": [128, [[indice du titre, nombre de playlists], …]] }, "tracks": [[titre, artiste], …] }
"""
import glob, json, math, os, sys, unicodedata, re
from collections import Counter
import polars as pl

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
DATASET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'dataset')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'voix', 'themes.json')
MIN_PLAYLISTS, TOP, MIN_COUNT, PARTS = 30, 40, 3, 12
STOP = set('playlist playlists ma mes mon my the of a an and et de des du la le les l d un une pour en au aux to for in on à a mix best new top vol n no me moi i'.split())


def fold(text: str) -> str:
    flat = unicodedata.normalize('NFD', text or '')
    flat = ''.join(c for c in flat if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', ' ', flat).strip()


def keys_of(title: str) -> set[str]:
    words = fold(title).split()[:8]
    out = {w for w in words if len(w) >= 3 and w not in STOP} | {w for w in words if w.isdigit() and len(w) >= 2}
    for a, b in zip(words, words[1:]):
        if not (a in STOP and b in STOP): out.add(f'{a} {b}')
    for a, b, c in zip(words, words[1:], words[2:]):
        if b in STOP and a not in STOP and c not in STOP: out.add(f'{a} {b} {c}')  # « roi lion », « reine des neiges »
    return out


def collect(lazy: pl.LazyFrame) -> pl.DataFrame:
    try: return lazy.collect(engine='streaming')
    except TypeError: return lazy.collect(streaming=True)


def main() -> None:
    tracks = pl.read_parquet(sorted(glob.glob(os.path.join(DATASET, 'tracks', '*.parquet'))), columns=['song_id', 'song_title', 'artist_name']).with_row_index('tid')
    files = sorted(glob.glob(os.path.join(DATASET, 'playlists', 'train', '*part*.parquet')))
    playlists = pl.scan_parquet(files).select('title', 'tracks').with_row_index('pid')
    titles = collect(playlists.select('pid', 'title'))
    total = titles.height
    print(f'{total} playlists, {tracks.height} titres', flush=True)

    per_playlist = [keys_of(t or '') for t in titles['title'].to_list()]
    count = Counter(k for keys in per_playlist for k in keys)
    kept = sorted(k for k, n in count.items() if n >= MIN_PLAYLISTS)
    kid = {k: i for i, k in enumerate(kept)}
    print(f'{len(kept)} thèmes dans au moins {MIN_PLAYLISTS} titres de playlists', flush=True)
    pids, kids = [], []
    for pid, keys in zip(titles['pid'].to_list(), per_playlist):
        for k in keys:
            if k in kid: pids.append(pid); kids.append(kid[k])
    pk = pl.DataFrame({'pid': pids, 'kid': kids}, schema={'pid': pl.UInt32, 'kid': pl.UInt32})
    del per_playlist, pids, kids

    pt = collect(playlists.select('pid', 'tracks').explode('tracks').join(tracks.lazy().select('tid', 'song_id'), left_on='tracks', right_on='song_id').select('pid', 'tid'))
    pt = pt.unique()  # un titre compte une fois par playlist
    everywhere = pt.group_by('tid').len().rename({'len': 'g'})
    print(f'{pt.height} couples playlist-titre', flush=True)

    best = []
    for part in range(PARTS):
        pairs = pk.filter(pl.col('kid') % PARTS == part).join(pt, on='pid').group_by('kid', 'tid').len().filter(pl.col('len') >= MIN_COUNT)
        best.append(pairs)
        print(f'  part {part + 1}/{PARTS} : {pairs.height} couples thème-titre', flush=True)
    pairs = pl.concat(best).join(everywhere, on='tid')
    sizes = pl.DataFrame({'kid': list(range(len(kept))), 'n': [count[k] for k in kept]}, schema={'kid': pl.UInt32, 'n': pl.UInt32})
    # Spécificité : combien de fois plus souvent dans les playlists du thème que dans l'ensemble. Sous 2, le titre est juste populaire.
    pairs = pairs.join(sizes, on='kid').with_columns(lift=(pl.col('len') / pl.col('n')) / (pl.col('g') / total)).filter(pl.col('lift') >= 2)
    pairs = pairs.with_columns(score=pl.col('len') * pl.col('lift').log()).sort('score', descending=True).group_by('kid', maintain_order=True).head(TOP)

    used = sorted(set(pairs['tid'].to_list()))
    local = {t: i for i, t in enumerate(used)}
    meta = tracks.filter(pl.col('tid').is_in(used)).sort('tid')
    out_tracks = [[t or '', a or ''] for t, a in zip(meta['song_title'].to_list(), meta['artist_name'].to_list())]
    keys: dict[str, list] = {}
    for k, t, c in zip(pairs['kid'].to_list(), pairs['tid'].to_list(), pairs['len'].to_list()):
        keys.setdefault(kept[k], [count[kept[k]], []])[1].append([local[t], c])
    keys = {k: v for k, v in keys.items() if len(v[1]) >= 5}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f: json.dump({'playlists': total, 'keys': keys, 'tracks': out_tracks}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(keys)} thèmes, {len(out_tracks)} titres → {OUT} ({os.path.getsize(OUT) / 1e6:.1f} Mo)')
    for k in ['ghibli', 'disney', 'star wars', 'naruto', 'annees 80']:
        if k in keys: print(f'  {k} ({keys[k][0]} playlists) :', ' · '.join(f'{out_tracks[i][0][:26]} ({out_tracks[i][1][:16]}, {c})' for i, c in keys[k][1][:7]))


main()
