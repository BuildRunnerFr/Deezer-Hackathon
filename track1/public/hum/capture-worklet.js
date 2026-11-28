// AudioWorklet du fredonnement : renvoie le micro au fil principal par paquets de 2048 échantillons.
// Fichier à part (et non un blob:) parce que la politique de sécurité du serveur n'autorise que les scripts de même origine.
class HumCapture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('hum-capture', HumCapture);
