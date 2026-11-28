# /// script
# requires-python = ">=3.12"
# dependencies = ["duckdb", "numpy", "pyarrow"]
# ///
"""Étiquettes d'humeur par titre, tirées des noms de playlists du dataset (lot humeur, ticket #28).

Le dataset n'a ni humeur, ni BPM, ni genre. Mais des dizaines de milliers de playlists portent une humeur dans leur nom
(« sad », « chill », « sport », « soirée »…). Chaque titre rangé dans ces playlists en hérite deux notes :
la valence (0 = triste, 1 = joyeux) et l'arousal (0 = calme, 1 = énergique). Les moyennes sont pondérées (une playlist
géante compte moins) puis lissées vers la moyenne générale (un titre vu 3 fois ne devient pas un extrême).
La valence et l'arousal écrits sont le rang (0 à 1) du titre parmi les titres gardés, pour que toute l'échelle serve.

    nice -n 10 uv run track1/scripts/mood/build.py --data "<dépôt principal>/data"

Écrit <data>/mood/humeurs.json (jamais dans git). La lecture passe par DuckDB, par morceaux, mémoire plafonnée.
"""

import argparse
import base64
import json
import re
import shutil
import time
from pathlib import Path

import duckdb
import numpy as np

# humeur → (valence, arousal, motif sur le nom de playlist en minuscules et sans accents). Français et anglais.
MOODS: dict[str, tuple[float, float, str]] = {
    "triste": (0.10, 0.22, r"\b(sad|sadness|triste|tristesse|depress\w*|deprime\w*|cry|crying|pleur\w*|chagrin|heartbr\w*|broken heart|coeur brise|rupture|break ?up|melanco\w*|seum)\b"),
    "nostalgie": (0.45, 0.35, r"\b(nostalg\w*|souvenirs?|memories|throwback)\b"),
    "calme": (0.58, 0.18, r"\b(chill\w*|calm|calme|relax\w*|detente|zen|peaceful|tranquille|pose|posey|lofi|lo-fi|douceur)\b"),
    "sommeil": (0.52, 0.04, r"\b(sleep\w*|dormir|dodo|sommeil|bedtime|berceuses?|lullab\w*)\b"),
    "concentration": (0.55, 0.24, r"\b(focus|study\w*|revisions?|reviser|concentration|etudier)\b"),
    "amour": (0.66, 0.36, r"\b(love|lovesongs?|amour|romantic|romantique|romance|in love)\b"),
    "joie": (0.93, 0.68, r"\b(happy|happiness|joie|joyeux|joyeuse|feel ?good|bonne humeur|good vibes?|smile|sourire)\b"),
    "fete": (0.85, 0.86, r"\b(party|fete|soiree|teuf|club|clubbing|fiesta|dancefloor|apero|ambiance|boite)\b"),
    "sport": (0.62, 0.93, r"\b(sport|workout|gym|muscu\w*|musculation|run|running|footing|jogging|training|fitness|cardio|crossfit)\b"),
    "motivation": (0.76, 0.83, r"\b(motiv\w*|power|boost|determination|energy|energie|energique|pump\w*|warm ?up|echauffement)\b"),
    "colere": (0.18, 0.90, r"\b(rage|angry|anger|colere|enerve\w*|haine|furious|aggressi\w*|agressi\w*|defouloir)\b"),
}
NAMES = list(MOODS)
SMOOTHING = 5.0  # poids de la moyenne générale ajouté à chaque titre

STOPWORDS = {
    "fr": "je tu les des une est pas que qui dans pour avec mais mon toi moi suis sur ça ai j'ai c'est elle nous vous",
    "en": "the you and my your i'm it's don't that this with be me what love when all know just like",
    "es": "que el los una por para con mi tu yo pero como más quiero te amor soy cuando",
    "pt": "que não uma pra você meu minha com eu mas como mais quero te amor sou quando",
    "de": "ich du der die das und nicht ist ein mit mein dich mir wir auf",
}
STOP = {lang: set(words.split()) for lang, words in STOPWORDS.items()}


def language(lyrics: str | None) -> str:
    """Langue devinée d'après les mots courants de l'extrait de paroles ; '' sans paroles ou sans majorité nette."""
    if not lyrics:
        return ""
    words = re.findall(r"[a-zà-ÿ']+", lyrics.lower().replace("’", "'"))[:120]
    scores = sorted(((sum(w in s for w in words), lang) for lang, s in STOP.items()), reverse=True)
    best, second = scores[0], scores[1]
    return best[1] if best[0] >= 3 and best[0] > second[0] else ""


def quoted(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def main() -> None:
    repo = Path(__file__).resolve().parents[3]
    args = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args.add_argument("--data", type=Path, default=repo / "data", help="dossier data/ qui contient tracks/ et playlists/")
    args.add_argument("--top", type=int, default=50_000, help="nombre de titres gardés (les mieux couverts)")
    args.add_argument("--min", type=int, default=4, help="nombre minimal de playlists d'humeur par titre")
    args.add_argument("--memory", default="3GB")
    opts = args.parse_args()
    out_dir = opts.data / "mood"
    out_dir.mkdir(parents=True, exist_ok=True)
    tmp = out_dir / "tmp"
    started = time.time()

    db = duckdb.connect()
    db.execute(f"SET memory_limit={quoted(opts.memory)}; SET threads=3; SET preserve_insertion_order=false; SET temp_directory={quoted(str(tmp))}")
    playlists = quoted(str(opts.data / "playlists" / "train" / "playlists_train-part-*.parquet"))
    tracks = quoted(str(opts.data / "tracks" / "tracks_metadata-part-*.parquet"))

    flags = ", ".join(f"regexp_matches(t, {quoted(rx)})::INT AS m_{name}" for name, (_, _, rx) in MOODS.items())
    hits = " + ".join(f"m_{n}" for n in NAMES)
    v = " + ".join(f"m_{n} * {MOODS[n][0]}" for n in NAMES)
    a = " + ".join(f"m_{n} * {MOODS[n][1]}" for n in NAMES)
    # Une seule lecture des titres de playlists ; les listes de titres ne sont gardées que pour les playlists d'humeur.
    db.execute(f"""
        CREATE TEMP TABLE mood_playlists AS
        WITH raw AS (SELECT strip_accents(lower(coalesce(title, ''))) AS t, tracks FROM read_parquet({playlists})),
             flagged AS (SELECT tracks, {flags} FROM raw)
        SELECT tracks, ({v}) / ({hits}) AS v, ({a}) / ({hits}) AS a, ({hits}) AS hits,
               least(1.0, 50.0 / greatest(len(tracks), 1)) AS w, {", ".join(f"m_{n}" for n in NAMES)}
        FROM flagged WHERE {hits} > 0
    """)
    total_playlists = db.execute(f"SELECT count(*) FROM read_parquet({playlists})").fetchone()[0]
    mood_count = db.execute("SELECT count(*) FROM mood_playlists").fetchone()[0]
    per_mood = dict(zip(NAMES, db.execute("SELECT " + ", ".join(f"sum(m_{n})" for n in NAMES) + " FROM mood_playlists").fetchone()))
    print(f"playlists : {total_playlists:,} dont {mood_count:,} avec une humeur ({time.time() - started:.0f} s)", flush=True)

    shares = ", ".join(f"sum(w * m_{n} / hits) AS s_{n}" for n in NAMES)
    db.execute(f"""
        CREATE TEMP TABLE scores AS
        SELECT song_id, count(*) AS n, sum(w) AS sw, sum(w * v) AS swv, sum(w * a) AS swa, {shares}
        FROM (SELECT unnest(tracks) AS song_id, v, a, w, hits, {", ".join(f"m_{n}" for n in NAMES)} FROM mood_playlists)
        GROUP BY song_id
    """)
    db.execute("DROP TABLE mood_playlists")
    covered = db.execute("SELECT count(*), count(*) FILTER (n >= ?), sum(n) FROM scores", [opts.min]).fetchone()
    mean_v, mean_a = db.execute("SELECT sum(swv) / sum(sw), sum(swa) / sum(sw) FROM scores").fetchone()
    print(f"titres vus dans une playlist d'humeur : {covered[0]:,}, dont {covered[1]:,} vus au moins {opts.min} fois ({time.time() - started:.0f} s)", flush=True)

    db.execute("CREATE TEMP TABLE best AS SELECT * FROM scores WHERE n >= ? ORDER BY sw DESC, song_id LIMIT ?", [opts.min, opts.top])
    kept_occurrences = db.execute("SELECT sum(n) FROM best").fetchone()[0]
    db.execute("DROP TABLE scores")
    cols = ", ".join(f"b.s_{n}" for n in NAMES)
    rows = db.execute(f"""
        SELECT b.song_id, t.artist_name, t.song_title, t.popularity_rank, t.collaborative_embedding, t.lyrics_extract,
               b.n, b.sw, b.swv, b.swa, {cols}
        FROM best b JOIN read_parquet({tracks}) t USING (song_id)
        WHERE t.artist_name IS NOT NULL AND t.song_title IS NOT NULL
        ORDER BY b.sw DESC, b.song_id
    """).fetchall()
    print(f"fiches jointes : {len(rows):,} ({time.time() - started:.0f} s)", flush=True)

    raw_v = np.array([(r[8] + SMOOTHING * mean_v) / (r[7] + SMOOTHING) for r in rows])
    raw_a = np.array([(r[9] + SMOOTHING * mean_a) / (r[7] + SMOOTHING) for r in rows])

    def ranks(x: np.ndarray) -> np.ndarray:
        order = np.argsort(x, kind="stable")
        out = np.empty(len(x))
        out[order] = np.linspace(0, 1, len(x))
        return out

    val, aro = ranks(raw_v), ranks(raw_a)
    items = []
    langs: dict[str, int] = {}
    for i, r in enumerate(rows):
        song_id, artist, title, popularity, emb, lyrics, n, sw = r[:8]
        tags = [round(100 * s / sw) for s in r[10:]]
        lang = language(lyrics)
        langs[lang or "?"] = langs.get(lang or "?", 0) + 1
        packed = base64.b64encode(np.asarray(emb, dtype=np.int8).tobytes()).decode() if emb and len(emb) == 128 else ""
        items.append([song_id, artist, title, int(popularity or 0), round(float(val[i]), 4), round(float(aro[i]), 4), int(n), lang, tags, packed])

    stats = {
        "playlists": total_playlists,
        "moodPlaylists": mood_count,
        "moodPlaylistsByMood": {k: int(x) for k, x in per_mood.items()},
        "tracksSeen": covered[0],
        "tracksSeenAtLeastMin": covered[1],
        "min": opts.min,
        "kept": len(items),
        "keptShareOfMoodOccurrences": round(kept_occurrences / covered[2], 3),
        "keptMedianMoodPlaylists": int(np.median([r[6] for r in rows])),
        "keptWithEmbedding": sum(1 for it in items if it[9]),
        "languages": dict(sorted(langs.items(), key=lambda kv: -kv[1])),
        "meanRaw": [round(mean_v, 3), round(mean_a, 3)],
    }
    target = out_dir / "humeurs.json"
    part = out_dir / "humeurs.json.part"
    fields = ["songId", "artist", "title", "popularity", "valence", "arousal", "n", "lang", "tags", "emb"]
    part.write_text(json.dumps({"version": 1, "moods": NAMES, "fields": fields, "stats": stats, "tracks": items}, ensure_ascii=False, separators=(",", ":")))
    part.replace(target)
    (out_dir / "couverture.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2))
    shutil.rmtree(tmp, ignore_errors=True)

    print(json.dumps(stats, ensure_ascii=False, indent=2))
    corners = {"triste et calme": (0, 0), "joyeux et énergique": (1, 1), "sombre et énergique": (0, 1), "doux et heureux": (1, 0)}
    top = items[:5000]  # les mieux couverts, pour un contrôle à l'œil
    for label, (cv, ca) in corners.items():
        near = sorted(top, key=lambda it: (it[4] - cv) ** 2 + (it[5] - ca) ** 2)[:8]
        print(f"{label} : " + " | ".join(f"{it[1]} – {it[2]}" for it in near))
    print(f"écrit : {target} ({target.stat().st_size / 1e6:.1f} Mo) en {time.time() - started:.0f} s")


if __name__ == "__main__":
    main()
