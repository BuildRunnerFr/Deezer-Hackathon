# Embeddings CLAP (laion/clap-htsat-unfused) des extraits du vivier + quelques mots. Tout en local, CPU.
import json, sys, numpy as np, librosa, torch
from transformers import ClapModel, ClapProcessor
torch.set_num_threads(12)
pool = json.load(open(sys.argv[1])); out = sys.argv[2]; words = sys.argv[3].split('|')
m = ClapModel.from_pretrained('laion/clap-htsat-unfused').eval(); p = ClapProcessor.from_pretrained('laion/clap-htsat-unfused')
embs = []
for i, t in enumerate(pool):
    y, _ = librosa.load(f"public/previews/{t['id']}.mp3", sr=48000, mono=True)
    # trois fenêtres de 10 s, moyenne
    segs = [y[k * 480000:(k + 1) * 480000] for k in range(3) if len(y) >= (k + 1) * 480000] or [y]
    with torch.no_grad():
        e = m.get_audio_features(**p(audio=segs, sampling_rate=48000, return_tensors='pt'))
    e = e if torch.is_tensor(e) else e.pooler_output
    e = torch.nn.functional.normalize(e, dim=-1).mean(0); e = e / e.norm()
    embs.append(e.numpy().tolist())
    if i % 20 == 0: print(i, t['artist'], flush=True)
with torch.no_grad():
    te = m.get_text_features(**p(text=words, return_tensors='pt', padding=True))
te = te if torch.is_tensor(te) else te.pooler_output
te = torch.nn.functional.normalize(te, dim=-1).numpy().tolist()
json.dump({'ids': [t['id'] for t in pool], 'audio': embs, 'words': dict(zip(words, te))}, open(out, 'w'))
print('ok', len(embs))
