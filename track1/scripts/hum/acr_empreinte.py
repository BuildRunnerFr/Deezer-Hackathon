# Empreintes ACRCloud calculées sur la machine, avec la bibliothèque officielle pyacrcloud
# (https://github.com/acrcloud/acrcloud_sdk_python, licence MIT, module natif acrcloud_extr_tool).
# Un fredonnement envoyé en data_type=audio renvoie le code 2004 : ACRCloud attend une « empreinte de fredonnement »
# (champ sample_hum, data_type=fingerprint), qu'on ne sait calculer qu'avec ce module.
#
# Entrée : l'enregistrement (WAV ou autre format audio) sur l'entrée standard.
# Sortie : une ligne JSON {"sample_hum": base64 | null, "sample": base64 | null} (sample = empreinte audio classique,
# utile si l'on fait écouter l'enregistrement original). Aucune clé ici : la signature et l'envoi restent côté Node.
# Lancé par track1/src/hum/acr.ts : uv run -p 3.12 --no-project --with pyacrcloud python scripts/hum/acr_empreinte.py
import base64
import json
import sys

from acrcloud import acrcloud_extr_tool

DUREE = 12  # secondes analysées, comme le SDK officiel


def encoder(octets):
    return base64.b64encode(octets).decode('ascii') if octets else None


def main():
    audio = sys.stdin.buffer.read()
    if not audio:
        print('Enregistrement vide.', file=sys.stderr)
        sys.exit(2)
    fredonnement = acrcloud_extr_tool.create_humming_fingerprint_by_filebuffer(audio, 0, DUREE, 2)
    reglages = {'filter_energy_min': 0, 'silence_energy_threshold': 100, 'silence_rate_threshold': 1}
    try:
        classique = acrcloud_extr_tool.create_fingerprint_by_filebuffer(audio, 0, DUREE, False, reglages)
    except Exception:
        classique = None
    print(json.dumps({'sample_hum': encoder(fredonnement), 'sample': encoder(classique)}))


if __name__ == '__main__':
    main()
