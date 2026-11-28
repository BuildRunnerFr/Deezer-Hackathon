import { useAudioData, visualizeAudio } from '@remotion/media-utils';
import { staticFile } from 'remotion';
// Spectre d'un extrait à une image donnée (relative au début de l'extrait dans la vidéo).
export function useSpectrum(file: string) { return useAudioData(staticFile(file)); }
export function binsAt(data: ReturnType<typeof useAudioData>, frame: number, n = 6, gain = 1): { bins: number[]; amp: number } {
  if (!data || frame < 0) return { bins: Array(n).fill(0), amp: 0 };
  const v = visualizeAudio({ fps: 30, frame, audioData: data, numberOfSamples: 32 });
  const pick = [1, 2, 3, 5, 7, 9, 12, 15, 18, 22].slice(0, n).map(i => Math.min(1, Math.sqrt(v[i] || 0) * 1.6 * gain));
  const amp = Math.min(1, Math.sqrt((v[0] + v[1] + v[2]) / 3) * 1.8 * gain);
  return { bins: pick, amp };
}
