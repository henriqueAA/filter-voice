// Sinal de ECG embutido e estágios RC de 1ª ordem usados na página /ecg.

import { analogMag, bilinear, digitalMag } from "./circuits";
import { ECG_B64, ECG_FS, ECG_LSB, ECG_OFFSET } from "./ecgData";

let cache: Float32Array | null = null;

/** Decodifica o ECG (volts, fs = ECG_FS). */
export function ecgSignal(): Float32Array {
  if (cache) return cache;
  const bin = atob(ECG_B64);
  const n = bin.length >> 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let q = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
    if (q & 0x8000) q -= 0x10000;
    out[i] = ECG_OFFSET + q * ECG_LSB;
  }
  return (cache = out);
}

export { ECG_FS };

export interface RC {
  R: number;
  C: number;
}

export type StageType = "lowpass" | "highpass";

export const fcOf = ({ R, C }: RC) => 1 / (2 * Math.PI * R * C);

/** Estágio RC isolado (fonte ideal, saída em aberto — garantido pelo buffer).
 *  Passa-baixas: H = 1/(1 + sRC).  Passa-altas: H = sRC/(1 + sRC). */
export function rcStage(type: StageType, v: RC, fs: number) {
  const tau = v.R * v.C;
  const num = type === "lowpass" ? [1] : [0, tau];
  const den = [1, tau];
  const fc = fcOf(v);
  const dig = bilinear(num, den, fs, fc);
  return { type, tau, fc, num, den, dig };
}

export type Stage = ReturnType<typeof rcStage>;

export const stageMag = (s: Stage, f: number) => analogMag(s.num, s.den, f);
export const stageDigMag = (s: Stage, f: number, fs: number) => digitalMag(s.dig.b, s.dig.a, f, fs);

/** Pontos de −3 dB (em relação ao ganho máximo) de |H(f)| numa grade log. */
export function minus3dB(mag: (f: number) => number, fLo: number, fHi: number) {
  const N = 3000;
  const fs: number[] = [];
  const g: number[] = [];
  for (let i = 0; i < N; i++) {
    const f = fLo * Math.pow(fHi / fLo, i / (N - 1));
    fs.push(f);
    g.push(20 * Math.log10(Math.max(mag(f), 1e-12)));
  }
  let iMax = 0;
  for (let i = 1; i < N; i++) if (g[i] > g[iMax]) iMax = i;
  const ref = g[iMax] - 3;
  const crossings: number[] = [];
  for (let i = 1; i < N; i++) {
    if ((g[i - 1] - ref) * (g[i] - ref) < 0) {
      const t = (ref - g[i - 1]) / (g[i] - g[i - 1]);
      crossings.push(fs[i - 1] * Math.pow(fs[i] / fs[i - 1], t));
    }
  }
  return { peakDb: g[iMax], peakF: fs[iMax], crossings };
}
