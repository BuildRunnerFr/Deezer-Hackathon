"""Banc d'essai du fredonnement, étape 2 : fredonnements de synthèse réalistes, sans jouer aucun son.

Pour chaque titre de <data>/banc/corpus.json :
  1. mélodie chantée de l'extrait de 30 s par RMVPE (modèle de hauteur de voix, déjà utilisé par rmvpe.py),
     gardée en cache dans <data>/banc/f0/<id>.npz (une valeur toutes les 10 ms, en Hz, 0 si non voisé) ;
  2. on choisit le passage le plus chanté de la durée voulue, puis on le rechante « à la façon d'un humain » :
     transposition de -5 à +5 demi-tons ramenée dans une tessiture de voix, tempo de ±15 %, fausses notes
     d'un demi-ton, petits trous de souffle comblés (legato), vibrato, timbre de voix (harmoniques et formants simples)
     en « hmmm » (bouche fermée, son nasal) ou « na-na » (voyelle a, attaque consonne à chaque note),
     bruit de salle, petite réverbération, saturation légère du micro ;
  3. écrit <data>/banc/fredons/<id>-v<k>.wav (16 kHz mono 16 bits, comme le front) et <data>/banc/fredons.json.
Tirage reproductible : la graine dépend du titre et du numéro de variante.

Usage (depuis la racine du dépôt) :
  data/hum/py/bin/python track1/scripts/hum/banc_fredons.py --data <data/hum> [--variants 2] [--only id,id]
"""
from __future__ import annotations

import argparse
import json
import sys
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from rmvpe import _get_model, _load  # noqa: E402  (même modèle et même lecture d'extrait que rmvpe.py)

SR = 16000
HOP = 0.01  # RMVPE : une trame toutes les 10 ms
DUREES = [6, 8, 10, 12]


def f0_extrait(data: Path, track_id: int) -> np.ndarray:
    cache = data / "banc" / "f0" / f"{track_id}.npz"
    if cache.exists():
        return np.load(cache)["f0"]
    audio, sr = _load(str(data / "banc" / "extraits" / f"{track_id}.mp3"))
    _, freq, conf, _ = _get_model().predict(audio.astype(np.float32), sr)
    f0 = np.where((conf >= 0.5) & (freq > 60) & (freq < 1200), freq, 0.0).astype(np.float32)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, f0=f0)
    return f0


def lisser(midi: np.ndarray, rayon: int = 3) -> np.ndarray:
    out = midi.copy()
    for i in np.flatnonzero(~np.isnan(midi)):
        w = midi[max(0, i - rayon): i + rayon + 1]
        out[i] = np.median(w[~np.isnan(w)])
    return out


def combler(midi: np.ndarray, max_trou: int) -> np.ndarray:
    """Comble les trous non voisés courts (consonnes, respirations brèves) : un fredonnement est legato."""
    out = midi.copy()
    v = np.flatnonzero(~np.isnan(out))
    for a, b in zip(v[:-1], v[1:]):
        if 1 < b - a <= max_trou:
            out[a + 1: b] = np.linspace(out[a], out[b], b - a + 1)[1:-1]
    return out


def retirer_courts(midi: np.ndarray, min_len: int) -> np.ndarray:
    out = midi.copy()
    i = 0
    while i < len(out):
        if np.isnan(out[i]):
            i += 1
            continue
        j = i
        while j < len(out) and not np.isnan(out[j]):
            j += 1
        if j - i < min_len:
            out[i:j] = np.nan
        i = j
    return out


def notes(midi: np.ndarray) -> list[tuple[int, int]]:
    """Découpe en notes : changement de hauteur de plus de 0,7 demi-ton ou silence."""
    out, debut = [], None
    for i, v in enumerate(midi):
        if np.isnan(v):
            if debut is not None:
                out.append((debut, i))
                debut = None
            continue
        if debut is None:
            debut = i
        elif abs(v - np.median(midi[debut:i])) > 0.7 and i - debut >= 4:
            out.append((debut, i))
            debut = i
    if debut is not None:
        out.append((debut, len(midi)))
    return out


def choisir_passage(midi: np.ndarray, longueur: int) -> int:
    """Début du passage le plus chanté (part de trames voisées la plus forte)."""
    voise = (~np.isnan(midi)).astype(float)
    if len(midi) <= longueur:
        return 0
    cumul = np.concatenate([[0], np.cumsum(voise)])
    scores = cumul[longueur:] - cumul[:-longueur]
    return int(np.argmax(scores))


def tirer(rng: np.random.Generator, variante: int) -> dict:
    return {
        "style": ["hmm", "na"][int(rng.integers(2))],
        "duree": int(rng.choice(DUREES)),
        "transpo": int(rng.integers(-5, 6)),
        "tempo": round(float(rng.uniform(0.85, 1.15)), 3),
        "fausses": round(float(rng.uniform(0.0, 0.15)), 3),
        "registre": ["grave", "aigu"][int(rng.integers(2))],
        "snr_db": round(float(rng.uniform(15, 35)), 1),
        "saturation": round(float(rng.uniform(1.0, 3.0)), 2),
        "vibrato": round(float(rng.uniform(0.05, 0.25)), 2),
        "glisse": round(float(rng.uniform(0.0, 0.4)), 2),
    }


def enveloppe_formants(freqs: np.ndarray, style: str) -> np.ndarray:
    if style == "hmm":  # bouche fermée : résonance nasale vers 250 Hz, anti-résonance vers 1 kHz, aigus très atténués
        f = [(250, 120, 1.0), (2200, 300, 0.08)]
    else:  # voyelle « a »
        f = [(750, 110, 1.0), (1200, 140, 0.6), (2600, 220, 0.25)]
    env = np.zeros_like(freqs)
    for fc, bw, g in f:
        env += g / (1 + ((freqs - fc) / bw) ** 2)
    return env + 0.01


def synthetiser(midi_10ms: np.ndarray, p: dict, rng: np.random.Generator) -> np.ndarray:
    """midi_10ms : hauteur MIDI par trame de 10 ms (nan = silence). Renvoie l'audio à 16 kHz."""
    n = int(len(midi_10ms) * HOP * SR)
    t_trames = np.arange(len(midi_10ms)) * HOP
    t = np.arange(n) / SR
    voise = (~np.isnan(midi_10ms)).astype(float)
    m = np.interp(t, t_trames, np.nan_to_num(midi_10ms, nan=np.nanmedian(midi_10ms)))
    gate = np.interp(t, t_trames, voise)
    # attaque et relâchement de 30 ms
    k = int(0.03 * SR)
    gate = np.convolve(gate, np.ones(k) / k, mode="same")
    # vibrato (5 à 6 Hz) et petite dérive aléatoire de justesse
    vib = p["vibrato"] * np.sin(2 * np.pi * rng.uniform(5, 6.2) * t)
    derive = np.interp(t, np.linspace(0, t[-1] if n else 1, 20), rng.normal(0, p.get("derive", 0.15), 20))
    f0 = 440 * 2 ** ((m + vib + derive - 69) / 12)
    phase = 2 * np.pi * np.cumsum(f0) / SR
    out = np.zeros(n)
    trame = int(0.01 * SR)
    f0_trames = f0[::trame]
    for h in range(1, 40):
        fh = f0_trames * h
        amp = enveloppe_formants(fh, p["style"]) * h ** -1.0 * (fh < SR / 2 - 500)
        if not amp.any():
            break
        out += np.repeat(amp, trame)[:n] * np.sin(h * phase + rng.uniform(0, 2 * np.pi))
    # souffle léger
    out += 0.02 * rng.normal(0, 1, n) * gate
    out *= gate
    if p["style"] == "na":  # consonne « n » : creux d'amplitude bref au début de chaque note
        dg = np.diff(np.concatenate([[0], (np.interp(t, t_trames, voise) > 0.5).astype(float)]))
        for d in np.flatnonzero(dg > 0):
            seg = slice(d, min(n, d + int(0.06 * SR)))
            out[seg] *= np.linspace(0.35, 1, seg.stop - seg.start)
    # petite pièce : réverbération exponentielle de 0,25 s
    ir_len = int(0.25 * SR)
    ir = rng.normal(0, 1, ir_len) * np.exp(-np.arange(ir_len) / (0.06 * SR))
    ir[0] = 1 / 0.15
    out = np.convolve(out, ir * 0.15)[:n]
    out /= np.max(np.abs(out)) + 1e-9
    # bruit de salle rose au rapport signal / bruit voulu
    blanc = rng.normal(0, 1, n)
    rose = np.real(np.fft.irfft(np.fft.rfft(blanc) / np.sqrt(np.arange(1, n // 2 + 2)), n))
    rose /= np.std(rose) + 1e-9
    puissance = np.mean(out[gate > 0.5] ** 2) if (gate > 0.5).any() else np.mean(out ** 2)
    out += rose * np.sqrt(puissance / 10 ** (p["snr_db"] / 10))
    # saturation douce du micro, puis niveau d'un micro de portable
    out = 0.45 * out / (np.max(np.abs(out)) + 1e-9)
    out = np.tanh(p["saturation"] * out) / p["saturation"] * 1.2
    return out


def fredon(f0: np.ndarray, p: dict, rng: np.random.Generator) -> tuple[np.ndarray, dict]:
    midi = np.where(f0 > 0, 69 + 12 * np.log2(np.maximum(f0, 1e-6) / 440), np.nan)
    midi = retirer_courts(lisser(midi, 2), 4)
    longueur = int(round(p["duree"] * p["tempo"] / HOP))  # tempo > 1 : on chante plus vite, on couvre plus de mélodie
    debut = choisir_passage(midi, longueur)
    seg = combler(midi[debut: debut + longueur], 25)
    # fausses notes : une note sur cinq environ décalée d'un demi-ton ; glissés entre notes
    for a, b in notes(seg):
        if rng.random() < p["fausses"]:
            seg[a:b] += rng.choice([-1, 1])
        if rng.random() < p["glisse"] and b - a > 6:
            seg[a: a + 5] += np.linspace(rng.choice([-1.0, 1.0]), 0, 5)
    # transposition puis tessiture : médiane vers 150 Hz (grave) ou 260 Hz (aigu), par octaves entières
    seg = seg + p["transpo"]
    cible = 69 + 12 * np.log2((150 if p["registre"] == "grave" else 260) / 440)
    med = np.nanmedian(seg) if np.isfinite(seg).any() else cible
    seg = seg + 12 * np.round((cible - med) / 12)
    # tempo : ré-échantillonnage temporel de la courbe vers la durée chantée
    sortie = int(p["duree"] / HOP)
    x = np.linspace(0, len(seg) - 1, sortie)
    idx = np.round(x).astype(int)
    seg_t = seg[np.clip(idx, 0, len(seg) - 1)]
    audio = synthetiser(seg_t, p, rng)
    return audio, {"debut_s": round(debut * HOP, 2), "voise": round(float(np.mean(~np.isnan(seg_t))), 2)}


def ecrire_wav(path: Path, audio: np.ndarray) -> None:
    import soundfile as sf

    sf.write(str(path), np.clip(audio, -1, 1), SR, subtype="PCM_16")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--variants", type=int, default=2)
    ap.add_argument("--only", default="")
    ap.add_argument("--fixe", default="{}", help="réglages imposés, JSON (ex. {\"fausses\": 0})")
    ap.add_argument("--premiere", type=int, default=0, help="numéro de la première variante")
    a = ap.parse_args()
    data = Path(a.data)
    corpus = json.loads((data / "banc" / "corpus.json").read_text())["tracks"]
    only = {int(x) for x in a.only.split(",") if x}
    out_dir = data / "banc" / "fredons"
    out_dir.mkdir(parents=True, exist_ok=True)
    manifeste_path = data / "banc" / "fredons.json"
    manifeste = json.loads(manifeste_path.read_text()) if manifeste_path.exists() else {}
    for t in corpus:
        if only and t["trackId"] not in only:
            continue
        f0 = f0_extrait(data, t["trackId"])
        for v in range(a.premiere, a.premiere + a.variants):
            rng = np.random.default_rng(zlib.crc32(f"{t['trackId']}-{v}".encode()))
            p = {**tirer(rng, v), **json.loads(a.fixe)}
            audio, info = fredon(f0, p, rng)
            nom = f"{t['trackId']}-v{v}.wav"
            ecrire_wav(out_dir / nom, audio)
            manifeste[nom] = {"trackId": t["trackId"], "title": t["title"], "artist": t["artist"], "genre": t["genre"], "variante": v, **p, **info}
            print(f"{nom}  {t['artist']} — {t['title']}  {p['style']} {p['duree']}s transpo {p['transpo']:+d} tempo {p['tempo']} voisé {info['voise']}", flush=True)
    manifeste_path.write_text(json.dumps(manifeste, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
