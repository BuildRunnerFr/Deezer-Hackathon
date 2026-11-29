# Les titres les plus populaires du dataset du hack (colonne popularity_rank, plus grand = plus écouté), pour la liste
# du gros catalogue hum2song. pyarrow vient de l'environnement du track 2 :
#   uv run --project track2 python -I track1/scripts/hum/h2s_dataset_top.py [combien]
# Écrit data/hum/h2s/dataset-top.json ([[artiste, titre], …]). Données du hack : restent dans data/, jamais dans git.
import json
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

root = Path(__file__).resolve().parents[3]
count = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
files = sorted((root / "data" / "tracks").glob("*.parquet"))
if not files:
    sys.exit(f"aucun fichier parquet dans {root / 'data' / 'tracks'}")
best: pa.Table | None = None
for f in files:  # un fichier à la fois : peu de mémoire
    t = pq.read_table(f, columns=["artist_name", "song_title", "popularity_rank"])
    t = t if best is None else pa.concat_tables([best, t])
    best = t.take(pc.select_k_unstable(t, k=min(count, t.num_rows), sort_keys=[("popularity_rank", "descending")]))
rows = [[r["artist_name"], r["song_title"]] for r in best.to_pylist()]
out = root / "data" / "hum" / "h2s" / "dataset-top.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(rows, ensure_ascii=False))
print(f"{len(rows)} titres → {out}")
