// Processamento de sinais: filtragem IIR, FFT/Welch, WAV e sinal de demonstração.

/** Filtro IIR em forma direta II transposta (precisão dupla). a[0] = 1. */
export function applyIIR(x: Float32Array, b: number[], a: number[]): Float32Array {
  const n = Math.max(b.length, a.length);
  const B = [...b, ...new Array(n - b.length).fill(0)];
  const A = [...a, ...new Array(n - a.length).fill(0)];
  const z = new Float64Array(n);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = B[0] * xi + z[0];
    for (let k = 1; k < n; k++) z[k - 1] = B[k] * xi - A[k] * yi + (k < n - 1 ? z[k] : 0);
    y[i] = yi;
  }
  return y;
}

/** FFT radix-2 in-place (re, im). */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2], ai = im[i + k + len / 2];
        const tr = ar * cr - ai * ci, ti = ar * ci + ai * cr;
        re[i + k + len / 2] = re[i + k] - tr;
        im[i + k + len / 2] = im[i + k] - ti;
        re[i + k] += tr;
        im[i + k] += ti;
        const nc = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nc;
      }
    }
  }
}

/** Espectro médio (Welch, janela de Hann, 50% de sobreposição) em dBFS.
 *  Uma senoide de amplitude 1 aparece perto de 0 dB. */
export function welchDb(x: Float32Array, start: number, end: number, nfft: number) {
  const win = new Float64Array(nfft);
  let wsum = 0;
  for (let i = 0; i < nfft; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (nfft - 1));
    wsum += win[i];
  }
  const half = nfft / 2;
  const acc = new Float64Array(half + 1);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  const len = end - start;
  const hop = nfft / 2;
  let frames = 0;
  const maxFrames = 600; // limita custo em arquivos longos
  const nPossible = len >= nfft ? Math.floor((len - nfft) / hop) + 1 : 1;
  const step = Math.max(1, Math.ceil(nPossible / maxFrames));
  for (let f = 0; f < nPossible; f += step) {
    const s = start + f * hop;
    for (let i = 0; i < nfft; i++) {
      const idx = s + i;
      re[i] = idx < end ? x[idx] * win[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k <= half; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  const scale = (2 / wsum) ** 2;
  const db = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) db[k] = 10 * Math.log10((acc[k] / frames) * scale + 1e-20);
  return db;
}

export function mixToMono(buf: AudioBuffer): Float32Array {
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

export function peakAbs(x: Float32Array) {
  let m = 0;
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    if (v > m) m = v;
  }
  return m;
}

export function rms(x: Float32Array) {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}

export function encodeWav(x: Float32Array, fs: number): Blob {
  const buf = new ArrayBuffer(44 + x.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + x.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, fs, true);
  v.setUint32(28, fs * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** Sinal sintético tipo voz: vogal /a/, fricativa /s/, vogal /i/ (≈ 3 s). */
export function demoVoice(fs = 44100): Float32Array {
  const dur = 3;
  const n = Math.floor(dur * fs);
  const src = new Float32Array(n);
  const voiced = new Float32Array(n);
  // trem de pulsos glotais com vibrato e entonação descendente
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const f0 = 140 - 20 * (t / dur) + 3 * Math.sin(2 * Math.PI * 5.5 * t);
    phase += f0 / fs;
    if (phase >= 1) {
      phase -= 1;
      src[i] = 1;
    }
    voiced[i] = t < 1.25 || t > 1.7 ? 1 : 0;
  }
  const resonate = (x: Float32Array, f: number, bw: number) => {
    const r = Math.exp((-Math.PI * bw) / fs);
    const c = 2 * r * Math.cos((2 * Math.PI * f) / fs);
    const y = new Float32Array(x.length);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = (1 - r) * x[i] + c * y1 - r * r * y2;
      y[i] = v;
      y2 = y1;
      y1 = v;
    }
    return y;
  };
  const vowel = (F: [number, number][], from: number, to: number) => {
    const seg = src.slice(Math.floor(from * fs), Math.floor(to * fs));
    let out = new Float32Array(seg.length);
    for (const [f, bw] of F) {
      const y = resonate(seg, f, bw);
      for (let i = 0; i < y.length; i++) out[i] += y[i] * (1000 / f);
    }
    return { out, offset: Math.floor(from * fs) };
  };
  const y = new Float32Array(n);
  const parts = [
    vowel([[730, 90], [1090, 110], [2440, 160], [3400, 250]], 0, 1.25), // /a/
    vowel([[300, 60], [2300, 120], [3000, 200], [3700, 250]], 1.7, dur), // /i/
  ];
  for (const { out, offset } of parts) for (let i = 0; i < out.length; i++) y[offset + i] += out[i];
  // fricativa /s/: ruído com ênfase em 4–8 kHz
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const noise = new Float32Array(n);
  for (let i = 0; i < n; i++) noise[i] = rnd();
  const sib = resonate(resonate(noise, 6000, 2500), 5500, 3000);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    const envS = t > 1.25 && t < 1.7 ? Math.sin((Math.PI * (t - 1.25)) / 0.45) : 0;
    y[i] = y[i] * voiced[i] + 6 * sib[i] * envS;
  }
  // envelope suave nas bordas e normalização
  const fade = Math.floor(0.03 * fs);
  for (let i = 0; i < fade; i++) {
    y[i] *= i / fade;
    y[n - 1 - i] *= i / fade;
  }
  const p = peakAbs(y) || 1;
  for (let i = 0; i < n; i++) y[i] *= 0.8 / p;
  return y;
}
