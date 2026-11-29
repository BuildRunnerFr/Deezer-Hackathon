"""Catalogue hum2song tiré de MIDI : des milliers de titres connus, sans traiter d'audio.

Un fichier MIDI est une partition jouable (des notes avec leur début, leur fin et leur hauteur). On en tire la
mélodie chantée, on la transforme en courbe de hauteur (midi_contour de hum2song), puis on l'encode en fenêtres
exactement comme les aperçus Deezer de h2s.py. Résultat : data/hum/h2s/midi/index-midi.npz, au format de index.npz.

Sources (data/hum/ext/<source>/, hors git, usage privé du hackathon, rien n'est redistribué) :
  clean_midi/clean_midi.tar.gz  Lakh MIDI « clean » (C. Raffel, CC BY 4.0), rangé en artiste/titre.mid
  pop909/pop909.tar.gz          POP909 (music-x-lab, MIT), piste MELODY ; surtout de la pop chinoise
  hooktheory/Hooktheory.json.gz Sheet Sage / Hooktheory (CC BY-NC-SA), mélodies de refrains et couplets
Ce sont des données non fiables : les archives sont lues en mémoire, jamais extraites, rien n'y est exécuté.

Étapes (depuis la racine du dépôt, toujours avec `nice -n 15` et `python -I`) :
  data/hum/py/bin/python -I track1/scripts/hum/h2s_midi.py candidats      → data/hum/ext/candidats.npz
  data/hum/py/bin/python -I track1/scripts/hum/h2s_midi.py correspondre   → data/hum/ext/deezer-map.json (cache)
  data/hum/py/bin/python -I track1/scripts/hum/h2s_midi.py index [--max 5000] [--poids 1]
        → data/hum/h2s/midi/index-midi.npz et titres-midi.json, les titres de plus haut rang Deezer d'abord
  data/hum/py/bin/python -I track1/scripts/hum/h2s_midi.py valider --poids 1 0.9 -- fichier.wav=trackId …
  data/hum/py/bin/python -I track1/scripts/hum/h2s_midi.py coherence --poids 1 0.9

NON BRANCHÉ (décision du 29/11) : le serveur de h2s.py charge les index*.npz posés directement dans data/hum/h2s/.
L'index MIDI est écrit dans le sous-dossier midi/, hors de sa portée.
Mesure du 29/11 (4 995 titres MIDI, 2 966 titres audio) : à poids plein, les MIDI font reculer les titres connus par
l'audio (leurs mélodies exactes attirent les fredonnements) : banc de 77 requêtes déformées top 1 60 → 53 %, 10 vrais
fredonnements top 3 6 → 3. `--poids` multiplie le cosinus des MIDI : à 0,9, top 1 58 %, top 3 vrais 5 ; à 0,8, aucune
perte, mais un titre connu par son seul MIDI ne remonte presque plus (top 3 : 13 % à 1, 9 % à 0,9, 4 % à 0,8).
"""

from __future__ import annotations

import argparse
import difflib
import gzip
import http.client
import io
import json
import os
import re
import struct
import sys
import tarfile
import threading
import time
import unicodedata
import urllib.parse
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.etree import ElementTree

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
EXT = ROOT / "data" / "hum" / "ext"
CANDIDATES = EXT / "candidats.npz"
DEEZER_MAP = EXT / "deezer-map.json"
H2S_DIR = ROOT / "data" / "hum" / "h2s"
MIDI_DIR = H2S_DIR / "midi"  # sous-dossier : le serveur de h2s.py ne le lit pas
MIDI_INDEX = MIDI_DIR / "index-midi.npz"
TITLES_MIDI = MIDI_DIR / "titres-midi.json"

VOCAL_LOW, VOCAL_HIGH = 48, 84
DRUM_CHANNEL = 9            # canal 10 de la norme MIDI, compté à partir de 0
MIN_NOTES = 30
MIN_MONOPHONY = 0.9
MAX_MIDI_BYTES = 2_000_000
MAX_SONG_S = 900.0
SIMILARITY = 0.85
DURATION_TOLERANCE_S = 10.0
REQUESTS_PER_S = 7.0
MAX_WINDOWS = 60


# ---------- lecture MIDI ----------
def _varlen(data: bytes, i: int) -> tuple[int, int]:
    value = 0
    for _ in range(4):
        byte = data[i]
        i += 1
        value = (value << 7) | (byte & 0x7F)
        if not byte & 0x80:
            return value, i
    raise ValueError("longueur MIDI invalide")


def read_midi(data: bytes):
    """→ liste de pistes {track, channel, name, program, notes: [(début_s, fin_s, hauteur)]}, une par couple
    (piste, canal) : un fichier de type 0 range tous les instruments dans une seule piste. parse_midi de hum2song
    ne garde ni les noms ni les canaux, d'où ce lecteur ; la carte des tempos est la sienne (TempoMap)."""
    from hum2song.midi_render import TempoMap

    if len(data) > MAX_MIDI_BYTES or data[:4] != b"MThd":
        raise ValueError("pas un fichier MIDI lisible")
    header = struct.unpack(">I", data[4:8])[0]
    _fmt, count, division = struct.unpack(">HHH", data[8:14])
    if division & 0x8000 or division == 0:
        raise ValueError("division MIDI non gérée")
    cursor = 8 + header
    tempos: list[tuple[int, int]] = []
    parts: dict[tuple[int, int], dict] = {}
    for index in range(min(count, 128)):
        while cursor + 8 <= len(data) and data[cursor:cursor + 4] != b"MTrk":  # bloc inconnu : sauté
            cursor += 8 + struct.unpack(">I", data[cursor + 4:cursor + 8])[0]
        if cursor + 8 > len(data):
            break
        size = struct.unpack(">I", data[cursor + 4:cursor + 8])[0]
        chunk = data[cursor + 8:cursor + 8 + size]
        cursor += 8 + size
        name, names, programs = "", [], {}
        opened: dict[tuple[int, int], int] = {}
        i, tick, running = 0, 0, None
        try:
            while i < len(chunk):
                delta, i = _varlen(chunk, i)
                tick += delta
                status = chunk[i]
                if status & 0x80:
                    i += 1
                    if status < 0xF0:
                        running = status
                elif running is None:
                    raise ValueError("statut MIDI absent")
                else:
                    status = running
                if status == 0xFF:
                    kind = chunk[i]
                    length, i = _varlen(chunk, i + 1)
                    payload = chunk[i:i + length]
                    i += length
                    if kind == 0x51 and length == 3:
                        tempos.append((tick, int.from_bytes(payload, "big")))
                    elif kind in (0x03, 0x04):  # nom de piste, nom d'instrument
                        names.append(payload.decode("latin-1", "replace").strip("\x00 \r\n\t"))
                    continue
                if status in (0xF0, 0xF7):
                    length, i = _varlen(chunk, i)
                    i += length
                    continue
                event, channel = status & 0xF0, status & 0x0F
                if event in (0xC0, 0xD0):
                    if event == 0xC0:
                        programs.setdefault(channel, chunk[i])
                    i += 1
                    continue
                if event == 0xF0:
                    raise ValueError("message système inattendu")
                a, b = chunk[i], chunk[i + 1]
                i += 2
                if event not in (0x80, 0x90):
                    continue
                key = (channel, a)
                if key in opened:  # note relancée ou relâchée : l'ancienne se termine ici
                    start = opened.pop(key)
                    if tick > start:
                        part = parts.setdefault((index, channel), {"ticks": []})
                        part["ticks"].append((start, tick, a))
                if event == 0x90 and b > 0:
                    opened[key] = tick
        except (IndexError, ValueError):
            pass  # piste tronquée : on garde ce qui a été lu
        name = " / ".join(dict.fromkeys(n for n in names if n))
        for (t, channel), part in parts.items():
            if t == index:
                part["name"], part["program"] = name, programs.get(channel)
    tempos = [(t, v) for t, v in tempos if v > 0]
    tempo_map = TempoMap.build(tempos, division)
    out = []
    for (index, channel), part in sorted(parts.items()):
        notes = sorted((tempo_map.seconds(a), tempo_map.seconds(b), p) for a, b, p in part["ticks"])
        out.append({"track": index, "channel": channel, "name": part.get("name", ""),
                    "program": part.get("program"), "notes": notes})
    return out


# ---------- piste chantée ----------
def _plain(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if not unicodedata.combining(c))


# Ordre de préférence des noms : la voix, puis « mélodie », puis « lead ».
NAME_RANKS = (re.compile(r"vocal|voice|voix|\bvox\b|chant(?!er)|\bsing|\bvoc\b"),
              re.compile(r"melod|melodie"),
              re.compile(r"\blead\b"))
NOT_SUNG = re.compile(r"back|bkg|\bbg\b|b\.?v\b|harm|choir|chorus|choeur|oohs?\b|aahs?\b|bass|basse|drum|perc|guit|gtr")


def monophony(notes) -> float:
    """Part des notes qui ne chevauchent pas la précédente de plus de la moitié de la plus courte des deux
    (un léger recouvrement de legato ne fait pas un accord)."""
    clash = 0
    for (a0, a1, _), (b0, b1, _) in zip(notes, notes[1:]):
        if min(a1, b1) - b0 > 0.5 * min(a1 - a0, b1 - b0):
            clash += 1
    return 1.0 - clash / max(len(notes) - 1, 1)


def in_range(notes) -> int:
    return sum(VOCAL_LOW <= p <= VOCAL_HIGH for _, _, p in notes)


def vocal_part(parts) -> tuple[list, str] | None:
    """→ (notes, méthode) : « nom:<nom de piste> » ou « mono » (piste monophonique la plus fournie dans la
    tessiture vocale), None si aucune piste ne convient. La batterie est toujours écartée."""
    usable = [p for p in parts if p["channel"] != DRUM_CHANNEL and len(p["notes"]) >= MIN_NOTES]
    per_track: dict[int, int] = {}
    for p in parts:
        per_track[p["track"]] = per_track.get(p["track"], 0) + 1
    for pattern in NAME_RANKS:
        named = []
        for p in usable:
            label = _plain(p["name"])
            if per_track[p["track"]] > 2 or not pattern.search(label) or NOT_SUNG.search(label):
                continue  # un nom qui couvre plusieurs instruments ne désigne pas la voix
            if in_range(p["notes"]) >= 0.7 * len(p["notes"]) and monophony(p["notes"]) >= 0.6:
                named.append(p)
        if named:
            best = max(named, key=lambda p: in_range(p["notes"]))
            return best["notes"], f"nom:{best['name'][:40]}"
    free = []
    for p in usable:
        bass = p["program"] is not None and 32 <= p["program"] <= 39
        if bass or re.search(r"bass|basse|drum|perc", _plain(p["name"])):
            continue
        if in_range(p["notes"]) >= 0.8 * len(p["notes"]) and monophony(p["notes"]) >= MIN_MONOPHONY \
                and len({n[2] for n in p["notes"]}) >= 5:
            free.append(p)
    if not free:
        return None
    return max(free, key=lambda p: in_range(p["notes"]))["notes"], "mono"


def hooktheory_notes(entry) -> list | None:
    """Mélodie Sheet Sage (temps en battements) → notes en secondes grâce à l'alignement sur l'enregistrement."""
    melody = (entry.get("annotations") or {}).get("melody")
    alignment = entry.get("alignment") or {}
    grid = alignment.get("refined") or alignment.get("user")
    if not melody or not grid or len(grid.get("beats") or []) < 2:
        return None
    beats = np.array(grid["beats"], dtype=float)
    times = np.array(grid["times"], dtype=float)
    if np.any(np.diff(beats) <= 0) or np.any(np.diff(times) <= 0):
        return None

    def seconds(beat: float) -> float:
        k = int(np.clip(np.searchsorted(beats, beat, side="right") - 1, 0, len(beats) - 2))
        return float(times[k] + (beat - beats[k]) * (times[k + 1] - times[k]) / (beats[k + 1] - beats[k]))

    notes = sorted((seconds(n["onset"]), seconds(n["offset"]), 60 + 12 * int(n["octave"]) + int(n["pitch_class"]))
                   for n in melody)
    origin = notes[0][0]
    notes = [(a - origin, b - origin, p) for a, b, p in notes if b > a]
    return notes or None


# ---------- noms ----------
def clean_name(name: str) -> str:
    """« Titre (Remastered 2011) [Live] - Radio Edit feat. X » → « Titre »."""
    out = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", name)
    out = re.split(r"(?i)\s[-–]\s.*(?:remaster|edit|version|mix|live|mono|stereo|single)", out)[0]
    out = re.split(r"(?i)\b(?:feat\.?|ft\.|featuring)\s", out)[0]
    out = re.sub(r"(?i)\b\d{4}\s+remaster(?:ed)?\b|\bremaster(?:ed)?\b", " ", out)
    return " ".join(out.replace('"', " ").replace("_", " ").split()) or " ".join(name.split())


def key_of(text: str) -> str:
    out = _plain(clean_name(text)).replace("&", " and ")
    out = re.sub(r"^\s*(the|les|la|le)\s+", "", out)
    return "".join(c for c in out if c.isalnum())


def similarity(a: str, b: str) -> float:
    x, y = key_of(a), key_of(b)
    if not x or not y:
        return 0.0
    return difflib.SequenceMatcher(None, x, y, autojunk=False).ratio()


def artist_forms(artist: str) -> list[str]:
    """clean_midi écrit parfois « Presley, Elvis »."""
    if artist.count(",") == 1:
        last, first = (s.strip() for s in artist.split(","))
        if last and first:
            return [artist, f"{first} {last}"]
    return [artist]


def best_match(candidate: dict, results: list[dict]) -> tuple[dict | None, str]:
    """Parmi les réponses Deezer : noms (artiste ET titre) semblables à 0,85 au moins, et durée à ±10 s quand elle
    est connue ; le plus fort rang gagne. → (réponse, "") ou (None, raison)."""
    reason = "nom"
    kept = []
    for r in results:
        if similarity(candidate["title"], r["title"]) < SIMILARITY:
            continue
        if max(similarity(a, r["artist"]) for a in artist_forms(candidate["artist"])) < SIMILARITY:
            continue
        durations = candidate.get("durations") or []
        if durations and r.get("duration") and min(abs(d - r["duration"]) for d in durations) > DURATION_TOLERANCE_S:
            reason = "durée"
            continue
        kept.append(r)
    if not kept:
        return None, reason
    return max(kept, key=lambda r: r.get("rank") or 0), ""


def match_entry(entry: dict, results: list[dict]) -> tuple[dict | None, str, list]:
    """→ (réponse Deezer, raison du refus, mélodies gardées). Si seule la durée des fichiers MIDI écarte le morceau,
    les mélodies Hooktheory (sans durée de morceau connue) restent valables : on garde elles seules."""
    match, reason = best_match(entry, results)
    if match:
        return match, "", entry["melodies"]
    annotated = [m for m in entry["melodies"] if m["dataset"] == "hooktheory"]
    if reason == "durée" and annotated:
        match, _ = best_match({**entry, "durations": []}, results)
        return match, "", annotated
    return None, reason, []


# ---------- candidats ----------
def _checked_members(path: Path, suffix: str):
    """Fichiers d'une archive, lus en mémoire un par un : rien n'est écrit sur le disque d'après ses chemins."""
    with tarfile.open(path, "r:gz") as tar:
        for member in tar:
            if member.isfile() and member.name.lower().endswith(suffix) and member.size <= MAX_MIDI_BYTES:
                yield member.name, tar.extractfile(member).read()


def _from_midi(data: bytes):
    try:
        parts = read_midi(data)
        found = vocal_part(parts)
        if not found:
            return None, None
        return found, max(b for part in parts for _, b, _ in part["notes"])
    except Exception:
        return None, None


def clean_midi_items(stats: dict):
    for name, data in _checked_members(EXT / "clean_midi" / "clean_midi.tar.gz", ".mid"):
        parts = name.split("/")
        if len(parts) != 3:
            continue
        title = re.sub(r"\.\d+$", "", parts[2][:-4])
        stats["fichiers"] += 1
        found, end = _from_midi(data)
        if not found or end > MAX_SONG_S:
            stats["sans piste"] += 1
            continue
        yield {"dataset": "clean_midi", "artist": parts[1], "title": title, "duration": end,
               "method": found[1], "notes": found[0]}


def pop909_index(data: bytes) -> dict[str, tuple[str, str]]:
    """index.xlsx (un zip de XML) → {numéro: (titre, artiste)}, lu sans bibliothèque de tableur."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for item in ElementTree.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
                shared.append("".join(t.text or "" for t in item.iter(f"{{{ns['m']}}}t")))
        rows = []
        for row in ElementTree.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(f"{{{ns['m']}}}row"):
            cells = {}
            for cell in row.findall("m:c", ns):
                column = re.sub(r"\d", "", cell.get("r", ""))
                value = cell.find("m:v", ns)
                if cell.get("t") == "s" and value is not None:
                    cells[column] = shared[int(value.text)]
                elif cell.get("t") == "inlineStr":
                    cells[column] = "".join(t.text or "" for t in cell.iter(f"{{{ns['m']}}}t"))
                elif value is not None:
                    cells[column] = value.text
            rows.append(cells)
    header = {str(v).strip().lower(): k for k, v in rows[0].items()}
    out = {}
    for cells in rows[1:]:
        number = cells.get(header.get("song_id", "A"))
        if number:
            out[str(int(float(number))).zfill(3)] = (cells.get(header.get("name", "B"), ""),
                                                    cells.get(header.get("artist", "C"), ""))
    return out


def pop909_items(stats: dict):
    path = EXT / "pop909" / "pop909.tar.gz"
    names = {}
    for _name, data in _checked_members(path, "pop909/index.xlsx"):
        names = pop909_index(data)
    for name, data in _checked_members(path, ".mid"):
        parts = name.split("/")
        if len(parts) != 4 or parts[3] != f"{parts[2]}.mid" or parts[2] not in names:
            continue  # les sous-dossiers versions/ répètent le même morceau
        title, artist = names[parts[2]]
        stats["fichiers"] += 1
        try:
            all_parts = read_midi(data)
            melody = next((p for p in all_parts if p["name"].upper().startswith("MELODY")), None)
            end = max(b for p in all_parts for _, b, _ in p["notes"])
        except Exception:
            melody = None
        if not melody or len(melody["notes"]) < MIN_NOTES or not title or not artist:
            stats["sans piste"] += 1
            continue
        yield {"dataset": "pop909", "artist": artist, "title": title, "duration": end,
               "method": "nom:MELODY", "notes": melody["notes"]}


def hooktheory_items(stats: dict):
    with gzip.open(EXT / "hooktheory" / "Hooktheory.json.gz", "rt", encoding="utf-8") as f:
        entries = json.load(f)
    for entry in entries.values():
        stats["fichiers"] += 1
        meta = entry.get("hooktheory") or {}
        try:
            notes = hooktheory_notes(entry)
        except (KeyError, TypeError, ValueError):
            notes = None
        if not notes or len(notes) < 8 or notes[-1][1] > MAX_SONG_S or not meta.get("artist") or not meta.get("song"):
            stats["sans piste"] += 1
            continue
        # La durée connue est celle de la vidéo YouTube annotée (introduction et générique compris), pas celle du
        # morceau : elle n'est pas comparée à Deezer.
        yield {"dataset": "hooktheory", "artist": str(meta["artist"]).replace("-", " "),
               "title": str(meta["song"]).replace("-", " "), "duration": None, "method": "hooktheory", "notes": notes}


def cmd_candidats(_args) -> None:
    """Une entrée par (artiste, titre) et par source. clean_midi : la meilleure version (piste nommée d'abord, puis
    le plus de notes) ; Hooktheory : toutes les sections annotées du morceau."""
    groups: dict[tuple[str, str], dict] = {}
    for dataset, source in (("clean_midi", clean_midi_items), ("pop909", pop909_items),
                            ("hooktheory", hooktheory_items)):
        stats = {"fichiers": 0, "sans piste": 0}
        for item in source(stats):
            key = (key_of(item["artist"]), key_of(item["title"]))
            if not all(key):
                continue
            group = groups.setdefault(key, {"artist": item["artist"], "title": item["title"], "sources": {}})
            group["sources"].setdefault(dataset, []).append(item)
        print(f"{dataset} : {stats['fichiers']} lus, {stats['sans piste']} sans piste chantée", flush=True)
    entries, arrays = [], []
    for key, group in groups.items():
        melodies, durations, popularity = [], [], 0
        for dataset in ("hooktheory", "clean_midi", "pop909"):
            items = group["sources"].get(dataset)
            if not items:
                continue
            popularity += 3 + min(len(items), 5)  # présent dans plusieurs sources ou en plusieurs versions
            if dataset == "hooktheory":
                chosen = items
            else:
                durations += [round(i["duration"], 1) for i in items]
                chosen = [max(items, key=lambda i: (i["method"].startswith("nom"), len(i["notes"])))]
            for item in chosen:
                melodies.append({"dataset": dataset, "method": item["method"], "a": len(arrays)})
                arrays.append(np.array(item["notes"], dtype=np.float32))
        # Sans fichier MIDI complet, aucune durée de morceau n'est connue.
        entries.append({"artist": group["artist"], "title": group["title"], "durations": durations,
                        "popularity": popularity, "melodies": melodies})
    entries.sort(key=lambda e: -e["popularity"])
    offsets = np.cumsum([0] + [len(a) for a in arrays])
    part = CANDIDATES.with_name("candidats.part.npz")
    np.savez(part, notes=np.concatenate(arrays), offsets=offsets, entries=json.dumps(entries, ensure_ascii=False))
    part.replace(CANDIDATES)
    print(f"{len(entries)} morceaux distincts → {CANDIDATES}")


def load_candidates():
    with np.load(CANDIDATES) as z:
        return z["notes"], z["offsets"], json.loads(str(z["entries"]))


# ---------- Deezer ----------
class RateLimit:
    def __init__(self, per_second: float):
        self.gap, self.next, self.lock = 1.0 / per_second, 0.0, threading.Lock()

    def wait(self) -> None:
        with self.lock:
            delay = self.next - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self.next = time.monotonic() + self.gap  # écart compté depuis le départ réel du précédent

    def pause(self, seconds: float) -> None:
        with self.lock:
            self.next = max(self.next, time.monotonic() + seconds)


def query_key(entry: dict) -> str:
    return f"{clean_name(artist_forms(entry['artist'])[-1])}|{clean_name(entry['title'])}"


_local = threading.local()
INCIDENTS = {"quota": 0, "réseau": 0}


def _get(path: str) -> dict:
    """GET sur api.deezer.com, une connexion gardée ouverte par fil d'exécution (trois fois plus rapide)."""
    connection = getattr(_local, "connection", None)
    if connection is None:
        connection = _local.connection = http.client.HTTPSConnection("api.deezer.com", timeout=8)
    try:
        connection.request("GET", path)
        return json.loads(connection.getresponse().read())
    except Exception:
        connection.close()
        _local.connection = None
        raise


def _ask(q: str, limit: RateLimit) -> list[dict] | None:
    for attempt in range(6):
        limit.wait()
        try:
            data = _get(f"/search?q={urllib.parse.quote(q)}&limit=5")
        except Exception:
            INCIDENTS["réseau"] += 1
            if attempt:  # la première coupure est souvent la connexion gardée que le serveur a fermée
                limit.pause(5)
            continue
        if "error" in data:
            if data["error"].get("code") == 4:  # quota dépassé (partagé avec les autres calculs de la machine)
                INCIDENTS["quota"] += 1
                limit.pause(5)
                continue
            return []
        return [{"id": t["id"], "title": t.get("title_short") or t["title"], "artist": t["artist"]["name"],
                 "duration": t.get("duration"), "rank": t.get("rank")} for t in data.get("data", [])]
    return None  # pas de réponse : sera redemandé au prochain passage


def deezer_search(query: str, limit: RateLimit, strict: bool = True) -> list[dict] | None:
    """Recherche par champs puis, si elle ne rend rien, recherche libre « artiste titre ». La recherche par champs
    rend très souvent une liste vide pour des titres présents (mesuré le 29/11 : Stromae « Papaoutai »). Les réponses
    des deux passent par le même filtre (best_match)."""
    artist, title = query.split("|", 1)
    if strict:
        results = _ask(f'artist:"{artist}" track:"{title}"', limit)
        if results or results is None:
            return results
    return _ask(f"{artist} {title}", limit)


def read_map() -> dict:
    return json.loads(DEEZER_MAP.read_text()) if DEEZER_MAP.exists() else {}


def write_json(path: Path, data) -> None:
    part = path.with_name(path.name + ".part")
    part.write_text(json.dumps(data, ensure_ascii=False))
    part.replace(path)


def known_names() -> list[set[tuple[str, str]]]:
    """Listes locales de titres populaires, de la plus utile à la moins utile : déjà indexés sur l'audio (ils servent à
    la validation), prévus dans le gros catalogue audio, puis les titres les plus suivis du dataset. Facultatives."""
    audio = set()
    for path in audio_indexes():
        with np.load(path) as z:
            audio |= {(m["artist"], m["title"]) for m in json.loads(str(z["meta"]))}
    lists = [audio]
    for name in ("titres-gros.json", "dataset-top.json"):
        path = H2S_DIR / name
        rows = json.loads(path.read_text()) if path.exists() else []
        lists.append({(r["artist"], r["title"]) if isinstance(r, dict) else (r[0], r[1]) for r in rows})
    return [{(key_of(a), key_of(t)) for a, t in names} for names in lists]


def by_priority(entries: list[dict]) -> list[dict]:
    """Le rang Deezer n'est connu qu'après la requête : on demande d'abord les morceaux connus pour être populaires,
    puis ceux qui sont présents dans plusieurs sources ou en plusieurs versions (ordre de candidats.npz)."""
    lists = known_names()

    def tier(entry: dict) -> int:
        keys = {(key_of(a), key_of(entry["title"])) for a in artist_forms(entry["artist"])}
        return next((k for k, names in enumerate(lists) if keys & names), len(lists))

    return sorted(entries, key=tier)  # tri stable : l'ordre de popularité reste à l'intérieur d'un palier


def cmd_correspondre(args) -> None:
    _, _, entries = load_candidates()
    cache = read_map()
    keys = dict.fromkeys(query_key(e) for e in by_priority(entries))
    if args.reprendre_vides:  # réponses vides d'un passage sans repli : recherche libre seule
        todo = [k for k in keys if cache.get(k) == []]
    else:
        todo = [k for k in keys if k not in cache]
    if args.limite:
        todo = todo[:args.limite]
    print(f"{len(entries)} morceaux, {len(todo)} requêtes à faire", flush=True)
    limit = RateLimit(args.debit)
    started = time.time()
    with ThreadPoolExecutor(max_workers=4) as pool:
        for start in range(0, len(todo), 250):
            batch = todo[start:start + 250]
            for key, results in zip(batch, pool.map(lambda k: deezer_search(k, limit, not args.reprendre_vides), batch)):
                if results is not None:
                    cache[key] = results
            write_json(DEEZER_MAP, cache)
            done = start + len(batch)
            found = sum(1 for e in entries if match_entry(e, cache.get(query_key(e), []))[0])
            print(f"{done}/{len(todo)} requêtes, {found} morceaux reconnus, {time.time() - started:.0f} s, incidents {INCIDENTS}", flush=True)


def matched_tracks(entries, cache) -> tuple[list[dict], dict]:
    """→ un titre par trackId Deezer (ses mélodies de toutes les sources réunies), du plus fort rang au plus faible."""
    tracks: dict[int, dict] = {}
    stats = {"demandés": 0, "reconnus": 0, "refus nom": 0, "refus durée": 0}
    for entry in entries:
        results = cache.get(query_key(entry))
        if results is None:
            continue
        stats["demandés"] += 1
        match, reason, melodies = match_entry(entry, results)
        if not match:
            stats[f"refus {reason}"] += 1
            continue
        stats["reconnus"] += 1
        track = tracks.setdefault(match["id"], {"trackId": match["id"], "title": match["title"],
                                                "artist": match["artist"], "rank": match.get("rank") or 0,
                                                "melodies": []})
        track["melodies"] += melodies
    return sorted(tracks.values(), key=lambda t: -t["rank"]), stats


# ---------- encodage ----------
def spread(items: list, count: int) -> list:
    """`count` éléments répartis régulièrement sur toute la liste."""
    if len(items) <= count:
        return items
    return [items[i] for i in np.linspace(0, len(items) - 1, count).round().astype(int)]


def track_windows(melodies, notes, offsets, h2s, cap: int) -> list[tuple[float, np.ndarray, str]]:
    """Fenêtres de h2s.py sur chaque mélodie du titre. Les copies exactes (à la tonalité près : un refrain répété)
    sont retirées, puis au plus `cap` fenêtres réparties sur tout le titre."""
    from hum2song.contour.features import midi_contour
    from hum2song.midi_render import MidiNote

    seen, out = set(), []
    for melody in melodies:
        a = melody["a"]
        rows = notes[offsets[a]:offsets[a + 1]]
        contour = midi_contour([MidiNote(float(s), float(e), int(p), 100) for s, e, p in rows])
        own = []
        for start, window in h2s.windows(contour):
            shape = np.nan_to_num(window - np.nanmedian(window), nan=99.0)
            digest = np.round(shape).astype(np.int8).tobytes()
            if digest not in seen:
                seen.add(digest)
                own.append((start, window, melody["dataset"]))
        out += sorted(own, key=lambda w: w[0])
    return spread(out, cap) if cap else out


def load_h2s():
    sys.path.insert(0, str(HERE))
    import h2s
    return h2s


def hum2song_path() -> None:
    sys.path.insert(0, str(H2S_DIR / "code" / "training" / "src"))


def cmd_index(args) -> None:
    import torch
    h2s = load_h2s()
    from hum2song.contour.evaluate import embed_contours

    notes, offsets, entries = load_candidates()
    tracks, stats = matched_tracks(entries, read_map())
    chosen = tracks[:args.max]
    print(f"{stats} ; {len(tracks)} titres Deezer distincts, {len(chosen)} retenus", flush=True)
    device = torch.device("mps" if torch.backends.mps.is_available() and not args.cpu else "cpu")
    torch.set_num_threads(2)
    encoder = _encoder(h2s).to(device)
    cache_path = EXT / f"vecteurs-{args.fenetres}.npz"
    cache = _read_vectors(cache_path)
    started = time.time()
    fresh = 0
    for first in range(0, len(chosen), 200):
        block = [t for t in chosen[first:first + 200] if _signature(t) not in cache]
        wins = [track_windows(t["melodies"], notes, offsets, h2s, args.fenetres) for t in block]
        contours = [w[1] for group in wins for w in group]
        vectors = embed_contours(encoder, contours, device, batch_size=64) if contours else np.zeros((0, 256))
        k = 0
        for track, group in zip(block, wins):
            cache[_signature(track)] = (np.array([w[0] for w in group], dtype=np.float32),
                                        vectors[k:k + len(group)].astype(np.float32),
                                        [w[2] for w in group])
            k += len(group)
        fresh += k
        load = os.getloadavg()[0]
        print(f"{min(first + 200, len(chosen))}/{len(chosen)} titres, {fresh} fenêtres encodées, "
              f"{time.time() - started:.0f} s, charge {load:.1f}", flush=True)
        if block and load > 20:
            time.sleep(30)  # le Mac sature : on ralentit pour laisser passer les autres calculs
    _write_vectors(cache_path, cache)
    write_index(chosen, cache, args.sortie, args.poids)


def _encoder(h2s):
    """L'encodeur seul : h2s.models() chargerait aussi RMVPE, inutile pour des MIDI."""
    import torch
    from hum2song.contour.config import ContourConfig
    from hum2song.contour.model import ContourEncoder
    payload = torch.load(h2s.WEIGHTS / "e2b_best.pt", map_location="cpu", weights_only=True)
    cfg = ContourConfig(**payload["config"])
    encoder = ContourEncoder(dim=cfg.dim, layers=cfg.layers, heads=cfg.heads, dropout=cfg.dropout,
                             out_dim=cfg.out_dim, temperature_init=cfg.temperature_init)
    encoder.load_state_dict(payload["model"])
    return encoder.eval()


def _signature(track: dict) -> str:
    return f"{track['trackId']}:{','.join(str(m['a']) for m in track['melodies'])}"


def _read_vectors(path: Path) -> dict:
    """Vecteurs déjà calculés : agrandir le catalogue ne recalcule que les nouveaux titres. Le cache dépend de
    candidats.npz : il est ignoré si celui-ci a changé."""
    if not path.exists():
        return {}
    with np.load(path) as z:
        if str(z["stamp"]) != _stamp():
            return {}
        keys, counts = json.loads(str(z["keys"])), z["counts"]
        starts, vectors, sets = z["starts"], z["vectors"], json.loads(str(z["datasets"]))
    ends = np.cumsum(counts)
    return {k: (starts[e - c:e], vectors[e - c:e], sets[e - c:e]) for k, c, e in zip(keys, counts, ends)}


def _stamp() -> str:
    st = CANDIDATES.stat()
    return f"{st.st_size}:{st.st_mtime_ns}"


def _write_vectors(path: Path, cache: dict) -> None:
    values = list(cache.values())
    part = path.with_name(path.stem + ".part.npz")
    np.savez(part, stamp=_stamp(), keys=json.dumps(list(cache)), counts=np.array([len(v[0]) for v in values]),
             starts=np.concatenate([v[0] for v in values]), vectors=np.concatenate([v[1] for v in values]),
             datasets=json.dumps([d for v in values for d in v[2]]))
    part.replace(path)


def title_entry(track: dict, datasets: list[str]) -> dict:
    used = set(datasets)
    melodies = [m for m in track["melodies"] if m["dataset"] in used]
    return {"trackId": track["trackId"], "title": track["title"], "artist": track["artist"], "source": "midi",
            "dataset": "+".join(dict.fromkeys(m["dataset"] for m in melodies)),
            "method": " ; ".join(dict.fromkeys(m["method"] for m in melodies)), "rank": track["rank"]}


def write_index(chosen: list[dict], cache: dict, out: Path, weight: float) -> None:
    ids, starts, vectors, meta = [], [], [], []
    for track in chosen:
        s, v, datasets = cache[_signature(track)]
        if not len(s):
            continue
        ids += [track["trackId"]] * len(s)
        starts.append(s)
        vectors.append(v * np.float32(weight))
        meta.append(title_entry(track, datasets) | ({"weight": weight} if weight != 1 else {}))
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(out.stem + ".part")
    with open(part, "wb") as f:  # par un fichier ouvert : numpy n'ajoute pas « .npz », le nom reste hors index*.npz
        np.savez(f, ids=np.array(ids, dtype=np.int64), starts=np.concatenate(starts),
                 vectors=np.concatenate(vectors), meta=json.dumps(meta, ensure_ascii=False))
    part.replace(out)
    write_json(TITLES_MIDI, meta)
    by_source: dict[str, int] = {}
    for m in meta:
        by_source[m["dataset"]] = by_source.get(m["dataset"], 0) + 1
    methods = {"nom": 0, "mono": 0, "hooktheory": 0}
    for m in meta:
        for kind in methods:
            methods[kind] += any(p.startswith(kind) for p in m["method"].split(" ; "))
    print(f"index : {len(meta)} titres, {len(ids)} fenêtres → {out}\npar source : {by_source}\n"
          f"par méthode de piste : {methods}", flush=True)


# ---------- validation ----------
def audio_indexes() -> list[Path]:
    """Tous les index faits sur de l'audio : index.npz et les index*.npz ajoutés à côté, sauf celui des MIDI."""
    return sorted((p for p in H2S_DIR.glob("index*.npz")
                   if not p.name.startswith("index-midi") and ".part" not in p.name),
                  key=lambda p: (p.name != "index.npz", p.name))


def load_vectors(paths: list[Path]):
    ids, vectors, meta = [], [], {}
    for path in paths:
        with np.load(path) as z:
            ids.append(z["ids"])
            vectors.append(z["vectors"])
            for m in json.loads(str(z["meta"])):
                meta.setdefault(m["trackId"], m)  # l'index audio, donné en premier, garde ses noms
    return np.concatenate(ids), np.concatenate(vectors), meta


def track_scores(queries: np.ndarray, ids: np.ndarray, vectors: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Score de h2s.rank_contour (branche hum2song-app) : moyenne de la meilleure fenêtre du titre pour la requête
    entière et de la moyenne de ce meilleur score sur la requête entière et ses sous-fenêtres."""
    order = np.argsort(ids, kind="stable")
    tids, first = np.unique(ids[order], return_index=True)
    sims = queries @ vectors[order].T
    per_track = np.maximum.reduceat(sims, first, axis=1)
    return tids, (per_track[0] + per_track.mean(axis=0)) / 2


def rank_of(tids: np.ndarray, scores: np.ndarray, tid: int) -> int | None:
    at = np.flatnonzero(tids == tid)
    return int(np.sum(scores > scores[at[0]]) + 1) if len(at) else None


def query_variants(q: np.ndarray) -> list[np.ndarray]:
    """La requête entière puis ses morceaux de 5 et 7 s tous les 1 s (mêmes réglages que la branche
    hum2song-app, recopiés ici pour valider avant qu'elle soit fusionnée)."""
    from hum2song.contour.features import FRAME_S, trim_unvoiced
    out = [q]
    hop = int(1.0 / FRAME_S)
    for seconds in (5.0, 7.0):
        n = int(seconds / FRAME_S)
        if len(q) > n + int(0.5 / FRAME_S):
            for start in [*range(0, len(q) - n, hop), len(q) - n]:
                w = q[start:start + n]
                if np.mean(~np.isnan(w)) >= 0.35:
                    out.append(trim_unvoiced(w))
    return out


def midi_only(both, midi, tid: int) -> tuple[np.ndarray, np.ndarray]:
    """Le catalogue réuni où `tid` n'a pas d'audio : seules ses fenêtres MIDI restent. C'est le service rendu à un
    titre que seul le MIDI apporte."""
    ids, vectors = both[0], both[1]
    keep = ids != tid
    own = midi[0] == tid
    return (np.concatenate([ids[keep], midi[0][own]]), np.concatenate([vectors[keep], midi[1][own]]))


def weighted(midi, weight: float):
    """Poids du MIDI : le cosinus de ses fenêtres est multiplié par `weight` (la longueur des vecteurs le porte, la
    recherche de h2s.py n'a rien à changer)."""
    return midi[0], midi[1] * np.float32(weight), midi[2]


def union(audio, midi):
    return np.concatenate([audio[0], midi[0]]), np.concatenate([audio[1], midi[1]]), midi[2] | audio[2]


def cmd_valider(args) -> None:
    """Sur les titres présents dans les deux index, rang du bon titre avec l'index audio seul, l'index MIDI seul
    (mêmes titres en face) puis les deux réunis (tous les titres), sur de vrais fredonnements."""
    h2s = load_h2s()
    from hum2song.contour.evaluate import query_contour

    audio = load_vectors(audio_indexes())
    midi = load_vectors([args.midi])
    common = np.array(sorted(set(audio[2]) & set(midi[2])), dtype=np.int64)
    print(f"audio {len(audio[2])} titres, MIDI {len(midi[2])}, communs {len(common)}, "
          f"réunis {len(set(audio[2]) | set(midi[2]))}")
    queries = []
    for pair in args.cas:
        path, tid = pair.rsplit("=", 1)
        q = query_contour(h2s.contour_of(h2s.f0_track(h2s.decode(path, h2s.RATE))))
        queries.append((Path(path).name, int(tid), h2s.embed(query_variants(q))))
    report(queries, audio, midi, common, args.poids, detail=True)


def cmd_coherence(args) -> None:
    """Banc de cohérence : un extrait déformé de 10 s de la courbe RMVPE de l'aperçu (la requête de `h2s.py banc
    --coherence --deforme`). La requête vient du même enregistrement que l'index audio : le test le favorise."""
    h2s = load_h2s()
    from hum2song.contour.evaluate import query_contour
    from hum2song.contour.features import FRAME_S

    audio = load_vectors(audio_indexes())
    midi = load_vectors([args.midi])
    common = np.array(sorted(t for t in set(audio[2]) & set(midi[2]) if (h2s.TRACKS / f"{t}.npz").exists()),
                      dtype=np.int64)
    rng = np.random.default_rng(20261128)
    queries = []
    for tid in rng.permutation(common):
        if len(queries) >= args.max:
            break
        contour = h2s.contour_of(np.load(h2s.TRACKS / f"{tid}.npz")["mix"])
        n = int(10 / FRAME_S)
        starts = [s for s in range(0, max(len(contour) - n, 1), int(1 / FRAME_S))
                  if np.mean(~np.isnan(contour[s:s + n])) >= 0.4]
        if not starts:
            continue
        start = int(rng.choice(starts))
        q = query_contour(h2s.deform(contour[start:start + n], rng)[0])
        queries.append((str(tid), int(tid), h2s.embed(query_variants(q))))
    print(f"{len(queries)} requêtes déformées, {len(common)} titres communs, "
          f"réunis {len(set(audio[2]) | set(midi[2]))}")
    report(queries, audio, midi, common, args.poids, detail=False)


def report(queries, audio, midi, common, weights: list[float], detail: bool) -> None:
    """Rang du bon titre : sur les seuls titres communs (audio puis MIDI), dans le catalogue audio, dans le catalogue
    réuni à chaque poids, et quand le titre n'a que sa version MIDI."""
    both = union(audio, midi)
    sets = {name: (i[np.isin(i, common)], v[np.isin(i, common)]) for name, (i, v, _) in
            (("communs audio", audio), ("communs midi", midi))}
    sets["audio seul"] = audio[:2]
    rows = {name: [] for name in sets}
    for weight in weights:
        rows[f"réunis ×{weight}"], rows[f"titre MIDI seul ×{weight}"] = [], []
    for label, tid, vectors in queries:
        row = {}
        for name, (i, v) in sets.items():
            if not name.startswith("communs") or tid in common:
                row[name] = rank_of(*track_scores(vectors, i, v), tid)
        for weight in weights:
            light = weighted(midi, weight)
            heavy = union(audio, light)
            row[f"réunis ×{weight}"] = rank_of(*track_scores(vectors, heavy[0], heavy[1]), tid)
            if tid in midi[2]:
                row[f"titre MIDI seul ×{weight}"] = rank_of(
                    *track_scores(vectors, *midi_only(heavy, light, tid)), tid)
        if detail:
            title = (both[2].get(tid) or {}).get("title", tid)
            print(json.dumps({"fichier": label, "titre": title, **row}, ensure_ascii=False), flush=True)
        for name, rank in row.items():
            if rank:
                rows[name].append(rank)
    for name, ranks in rows.items():
        if ranks:
            r = np.array(ranks)
            print(f"{name:22s} n={len(r):3d}  top 1 {np.sum(r == 1):3d} ({100 * np.mean(r == 1):.0f} %)  "
                  f"top 3 {np.sum(r <= 3):3d} ({100 * np.mean(r <= 3):.0f} %)  rang médian {np.median(r):.0f}")


def main() -> None:
    hum2song_path()
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("candidats")
    c = sub.add_parser("correspondre")
    c.add_argument("--limite", type=int, default=0)
    c.add_argument("--reprendre-vides", action="store_true")
    c.add_argument("--debit", type=float, default=REQUESTS_PER_S)
    i = sub.add_parser("index")
    i.add_argument("--max", type=int, default=5000)
    i.add_argument("--fenetres", type=int, default=MAX_WINDOWS)
    i.add_argument("--sortie", type=Path, default=MIDI_INDEX)
    i.add_argument("--poids", type=float, default=1.0)
    i.add_argument("--cpu", action="store_true")
    v = sub.add_parser("valider")
    v.add_argument("cas", nargs="+")
    v.add_argument("--midi", type=Path, default=MIDI_INDEX)
    v.add_argument("--poids", type=float, nargs="+", default=[1.0])
    k = sub.add_parser("coherence")
    k.add_argument("--midi", type=Path, default=MIDI_INDEX)
    k.add_argument("--max", type=int, default=150)
    k.add_argument("--poids", type=float, nargs="+", default=[1.0])
    a = p.parse_args()
    {"candidats": cmd_candidats, "correspondre": cmd_correspondre, "index": cmd_index, "valider": cmd_valider,
     "coherence": cmd_coherence}[a.cmd](a)


if __name__ == "__main__":
    main()
