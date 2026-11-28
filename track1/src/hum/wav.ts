// Décodage d'un fichier WAV PCM 16 bits (mono ou multicanal) en échantillons Float32 mono entre -1 et 1.
// Les canaux sont moyennés. Tout autre format (compressé, 8/24/32 bits, flottant) est refusé par une erreur 'invalid_wav'.
export type Pcm = {samples: Float32Array; sampleRate: number};

export function decodeWav(buffer: Buffer): Pcm {
  const fail = (): never => {throw new Error('invalid_wav');};
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') fail();
  let format = 0, channels = 0, sampleRate = 0, bits = 0, data: Buffer | null = null;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8, end = Math.min(buffer.length, start + size); // un enregistreur de navigateur peut annoncer une taille trop grande
    if (id === 'fmt ' && end - start >= 16) {
      format = buffer.readUInt16LE(start); channels = buffer.readUInt16LE(start + 2);
      sampleRate = buffer.readUInt32LE(start + 4); bits = buffer.readUInt16LE(start + 14);
      if (format === 0xfffe && end - start >= 26) format = buffer.readUInt16LE(start + 24); // WAVE_FORMAT_EXTENSIBLE : sous-format
    } else if (id === 'data') {data = buffer.subarray(start, end); break;}
    offset = start + size + (size % 2); // les morceaux sont alignés sur 2 octets
  }
  if (format !== 1 || bits !== 16 || channels < 1 || sampleRate < 1000 || sampleRate > 384000 || !data) fail();
  const frames = Math.floor(data!.length / (2 * channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += data!.readInt16LE((i * channels + c) * 2);
    samples[i] = sum / channels / 32768;
  }
  return {samples, sampleRate};
}

// Fabrique un WAV PCM 16 bits mono (tests et outils).
export function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0, 'ascii'); out.writeUInt32LE(36 + samples.length * 2, 4); out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii'); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24); out.writeUInt32LE(sampleRate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii'); out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return out;
}
