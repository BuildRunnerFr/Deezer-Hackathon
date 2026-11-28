# Empreintes ACRCloud calculées sur la machine, avec la bibliothèque officielle pyacrcloud
# (https://github.com/acrcloud/acrcloud_sdk_python, licence MIT, module natif acrcloud_extr_tool).
# Un fredonnement envoyé en data_type=audio renvoie le code 2004 : ACRCloud attend une « empreinte de fredonnement »
# (champ sample_hum, data_type=fingerprint), qu'on ne sait calculer qu'avec ce module.
#
# Avant l'empreinte, la prise est nettoyée : composante continue retirée, passe-haut à 80 Hz (souffle, chocs du micro),
# passage en 8 000 Hz mono 16 bits, silences du début et de la fin coupés, crête ramenée à -1 dBFS.
# Puis on fait une empreinte de la prise entière et, si elle dure assez, de deux fenêtres de 7 à 9 s autour des passages
# les plus énergiques : ACRCloud reconnaît parfois mieux un extrait plus court et plus net.
#
# Entrée : l'enregistrement sur l'entrée standard (WAV PCM ; un autre format part tel quel, sans nettoyage ni fenêtre).
# Sortie : une ligne JSON {"windows": [{"label", "offset_ms", "duration_ms", "sample_hum": base64, "sample": base64 | null}]}
# (sample = empreinte audio classique, seulement sur la prise entière). Aucune clé ici : la signature reste côté Node.
# Mesure : ACR_SANS_NETTOYAGE=1 ou ACR_SANS_FENETRES=1 dans l'environnement désactive l'étape correspondante.
# Lancé par track1/src/hum/acr.ts : uv run -p 3.12 --no-project --with pyacrcloud --with numpy python scripts/hum/acr_empreinte.py
import base64
import io
import os
import json
import math
import sys
import wave

import numpy as np
from acrcloud import acrcloud_extr_tool

TAUX = 8000
CRETE = 10 ** (-1 / 20)  # -1 dBFS
FENETRE_MAX, FENETRE_MIN = 9.0, 7.0  # secondes. Mesuré le 28 nov. : des fenêtres de 5 à 6 s sur des prises de 6 à 8 s
# ajoutent des faux candidats ; on ne découpe donc qu'au-delà de 9,5 s (prise entière + deux fenêtres de 7 à 9 s).
DUREE_ENTIERE_MAX = 15  # ACRCloud conseille moins de 15 s


def encoder(octets):
    return base64.b64encode(octets).decode('ascii') if octets else None


def lire_wav(octets):
    with wave.open(io.BytesIO(octets)) as w:
        canaux, largeur, taux, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        brut = w.readframes(n)
    if largeur == 2:
        x = np.frombuffer(brut, dtype='<i2').astype(np.float64) / 32768
    elif largeur == 1:
        x = (np.frombuffer(brut, dtype=np.uint8).astype(np.float64) - 128) / 128
    elif largeur == 4:
        x = np.frombuffer(brut, dtype='<i4').astype(np.float64) / 2 ** 31
    else:
        raise ValueError('WAV non pris en charge')
    return x.reshape(-1, canaux).mean(axis=1), taux


def reechantillonner(x, taux):
    # Par transformée de Fourier : les fréquences au-dessus de 4 kHz sont coupées, pas de repliement.
    if taux == TAUX or len(x) == 0:
        return x
    n = max(1, round(len(x) * TAUX / taux))
    spectre = np.fft.rfft(x)
    garde = n // 2 + 1
    return np.fft.irfft(spectre[:garde], n) * (n / len(x))


def passe_haut(x, coupure=80.0):
    # Butterworth d'ordre 2 (filtre biquadratique), appliqué par une boucle courte : 8 000 échantillons par seconde.
    w0 = 2 * math.pi * coupure / TAUX
    alpha = math.sin(w0) / math.sqrt(2)
    c = math.cos(w0)
    b0, b1, b2 = (1 + c) / 2, -(1 + c), (1 + c) / 2
    a0, a1, a2 = 1 + alpha, -2 * c, 1 - alpha
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    y = np.empty_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x.tolist()):
        s = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, v, y1, s
        y[i] = s
    return y


def energies(x, pas):
    n = len(x) // pas
    return np.sqrt(np.mean(x[: n * pas].reshape(n, pas) ** 2, axis=1)) if n else np.zeros(0)


def couper_silences(x):
    pas = TAUX // 50  # trames de 20 ms
    e = energies(x, pas)
    if not len(e) or e.max() <= 0:
        return x
    seuil = max(e.max() * 0.1, 1e-4)  # 20 dB sous la trame la plus forte
    actives = np.nonzero(e > seuil)[0]
    marge = int(0.15 * TAUX)
    debut = max(0, actives[0] * pas - marge)
    fin = min(len(x), (actives[-1] + 1) * pas + marge)
    return x[debut:fin]


def nettoyer(x, taux):
    x = x - x.mean()
    x = reechantillonner(x, taux)
    x = passe_haut(x)
    x = couper_silences(x)
    crete = np.abs(x).max() if len(x) else 0
    if crete > 0:
        x = x * (CRETE / crete)
    return x


def en_wav(x):
    tampon = io.BytesIO()
    with wave.open(tampon, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TAUX)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    return tampon.getvalue()


def fenetres(x):
    # Deux fenêtres autour des passages les plus énergiques, qui se chevauchent au plus de moitié.
    duree = len(x) / TAUX
    if duree < FENETRE_MIN + 2.5:
        return []
    longueur = min(FENETRE_MAX, max(FENETRE_MIN, duree - 2))
    pas = TAUX // 10  # trames de 100 ms
    e = energies(x, pas) ** 2
    k = int(longueur * 10)
    if len(e) <= k:
        return []
    somme = np.convolve(e, np.ones(k), mode='valid')
    choisies = []
    for i in np.argsort(-somme):
        if all(abs(int(i) - j) >= k // 2 for j in choisies):
            choisies.append(int(i))
        if len(choisies) == 2:
            break
    return sorted((j * pas, j * pas + k * pas) for j in choisies)


def empreinte(wav_octets, duree):
    return acrcloud_extr_tool.create_humming_fingerprint_by_filebuffer(wav_octets, 0, int(math.ceil(duree)), 2)


def main():
    audio = sys.stdin.buffer.read()
    if not audio:
        print('Enregistrement vide.', file=sys.stderr)
        sys.exit(2)
    try:
        x, taux = lire_wav(audio)
        x = reechantillonner(x - x.mean(), taux) if os.environ.get('ACR_SANS_NETTOYAGE') else nettoyer(x, taux)
    except Exception:
        x = None
    sorties = []
    reglages = {'filter_energy_min': 0, 'silence_energy_threshold': 100, 'silence_rate_threshold': 1}
    if x is None or len(x) < TAUX:
        # Pas un WAV lisible (ou presque vide après nettoyage) : la prise part telle quelle, comme avant.
        hum = acrcloud_extr_tool.create_humming_fingerprint_by_filebuffer(audio, 0, 12, 2)
        sorties.append({'label': 'brut', 'offset_ms': 0, 'duration_ms': None, 'sample_hum': encoder(hum), 'sample': None})
    else:
        entier = x[: DUREE_ENTIERE_MAX * TAUX]
        octets = en_wav(entier)
        try:
            classique = acrcloud_extr_tool.create_fingerprint_by_filebuffer(octets, 0, DUREE_ENTIERE_MAX, False, reglages)
        except Exception:
            classique = None
        sorties.append({'label': 'entier', 'offset_ms': 0, 'duration_ms': round(len(entier) / TAUX * 1000),
                        'sample_hum': encoder(empreinte(octets, len(entier) / TAUX)), 'sample': encoder(classique)})
        for n, (debut, fin) in enumerate([] if os.environ.get('ACR_SANS_FENETRES') else fenetres(x), 1):
            morceau = x[debut:fin]
            sorties.append({'label': f'fenetre{n}', 'offset_ms': round(debut / TAUX * 1000), 'duration_ms': round(len(morceau) / TAUX * 1000),
                            'sample_hum': encoder(empreinte(en_wav(morceau), len(morceau) / TAUX)), 'sample': None})
    print(json.dumps({'windows': [s for s in sorties if s['sample_hum'] or s['sample']]}))


if __name__ == '__main__':
    main()
