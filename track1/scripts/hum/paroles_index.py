# Index local des paroles pour la recherche « chanté avec les mots » : le dataset du hack donne un extrait de paroles
# (colonne lyrics_extract) ; on garde les titres les plus populaires dans une base SQLite à recherche plein texte (FTS5),
# que src/hum/lyrics.ts interroge. pyarrow vient de l'environnement du track 2 :
#   uv run --project track2 python -I track1/scripts/hum/paroles_index.py [combien]
# Écrit data/hum/paroles.db. Données du hack : restent dans data/, jamais dans git.
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

root = Path(__file__).resolve().parents[3]
count = int(sys.argv[1]) if len(sys.argv) > 1 else 250_000
files = sorted((root / "data" / "tracks").glob("*.parquet"))
if not files:
    sys.exit(f"aucun fichier parquet dans {root / 'data' / 'tracks'}")


def work(artist: str, title: str) -> str:
    """Même œuvre du même artiste (« (Remastered) », « - Radio Edit ») : une seule ligne."""
    text = unicodedata.normalize("NFD", f"{re.sub(r'[(\[].*?[)\]]', ' ', title).split(' - ')[0]}|{artist}".lower())
    return "".join(c for c in text if c.isalnum() or c == "|")


best: dict[str, tuple[int, str, str, str]] = {}
for f in files:  # un fichier à la fois : peu de mémoire
    t = pq.read_table(f, columns=["artist_name", "song_title", "popularity_rank", "lyrics_extract"])
    t = t.filter(pc.greater(pc.utf8_length(pc.fill_null(t["lyrics_extract"], "")), 40))
    t = t.take(pc.select_k_unstable(t, k=min(count, t.num_rows), sort_keys=[("popularity_rank", "descending")]))
    for r in t.to_pylist():
        key = work(r["artist_name"] or "", r["song_title"] or "")
        pop = r["popularity_rank"] or 0
        if key not in best or pop > best[key][0]:
            best[key] = (pop, r["artist_name"], r["song_title"], r["lyrics_extract"])
    del t
    pa.default_memory_pool().release_unused()
    print(f.name, len(best), flush=True)

# Un extrait court seulement (l'équivalent de 30 s de chanson), quoi que contienne le dataset.
rows = [(pop, artist, title, lyrics[:500]) for pop, artist, title, lyrics in sorted(best.values(), reverse=True)[:count]]
out = root / "data" / "hum" / "paroles.db"
part = out.with_suffix(".part")
part.unlink(missing_ok=True)
db = sqlite3.connect(part)
db.execute("CREATE VIRTUAL TABLE paroles USING fts5(artist UNINDEXED, title UNINDEXED, popularity UNINDEXED, lyrics,"
           " tokenize = 'unicode61 remove_diacritics 2')")
db.executemany("INSERT INTO paroles(popularity, artist, title, lyrics) VALUES (?, ?, ?, ?)", rows)
db.execute("INSERT INTO paroles(paroles) VALUES ('optimize')")
db.commit()
db.close()
part.replace(out)
print(f"{len(rows)} titres → {out} ({out.stat().st_size / 1e6:.0f} Mo)")
