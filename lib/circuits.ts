// Modelos de filtros passivos RC, RL e RLC.
// Hipóteses: fonte de tensão ideal (impedância zero) e saída em aberto (sem carga).
// Cada circuito vira uma função de transferência H(s) = N(s)/D(s), com
// coeficientes em potências crescentes de s: [c0, c1, c2, ...].

export type Kind = "R" | "L" | "C";
export type Family = "RC" | "RL" | "RLC";
export type ResponseType = "lowpass" | "highpass" | "bandpass" | "bandstop";

export const RESPONSE_LABEL: Record<ResponseType, string> = {
  lowpass: "Passa-baixas",
  highpass: "Passa-altas",
  bandpass: "Passa-faixa",
  bandstop: "Rejeita-faixa",
};

export interface Param {
  key: string;
  kind: Kind;
  default: number;
}

/** Elemento de uma escada: em série (no fio de cima) ou em derivação (para o terra).
 *  `parts` com mais de um item = componentes em série dentro do mesmo ramo. */
export interface LadderElement {
  pos: "series" | "shunt";
  parts: { kind: Kind; key: string }[];
}

export interface CircuitDef {
  id: string;
  family: Family;
  response: ResponseType;
  title: string;
  howOutput: string;
  params: Param[];
  ladder?: LadderElement[]; // ausente = topologia especial (duplo T)
  special?: "twinT";
}

export type Values = Record<string, number>;

// ---------- polinômios (potências crescentes) ----------
type Poly = number[];
const padd = (a: Poly, b: Poly): Poly => {
  const n = Math.max(a.length, b.length);
  const r = new Array(n).fill(0);
  for (let i = 0; i < n; i++) r[i] = (a[i] ?? 0) + (b[i] ?? 0);
  return r;
};
const pmul = (a: Poly, b: Poly): Poly => {
  const r = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) r[i + j] += a[i] * b[j];
  return r;
};
const ppow = (a: Poly, k: number): Poly => {
  let r: Poly = [1];
  for (let i = 0; i < k; i++) r = pmul(r, a);
  return r;
};

/** Impedância de um componente como fração racional n(s)/d(s). */
function impedance(kind: Kind, v: number): { n: Poly; d: Poly } {
  if (kind === "R") return { n: [v], d: [1] };
  if (kind === "L") return { n: [0, v], d: [1] }; // sL
  return { n: [1], d: [0, v] }; // 1/(sC)
}

/** H(s) de uma escada via matrizes ABCD com entradas polinomiais.
 *  Cada matriz é multiplicada pelo seu denominador; H = Dtotal / A. */
function ladderTF(ladder: LadderElement[], v: Values): { num: Poly; den: Poly } {
  let M: [Poly, Poly, Poly, Poly] = [[1], [0], [0], [1]]; // A B C D
  let scale: Poly = [1];
  for (const el of ladder) {
    // impedância do ramo (soma das partes em série)
    let z = impedance(el.parts[0].kind, v[el.parts[0].key]);
    for (const p of el.parts.slice(1)) {
      const q = impedance(p.kind, v[p.key]);
      z = { n: padd(pmul(z.n, q.d), pmul(q.n, z.d)), d: pmul(z.d, q.d) };
    }
    let E: [Poly, Poly, Poly, Poly];
    if (el.pos === "series") {
      E = [z.d, z.n, [0], z.d]; // d·[[1, Z],[0, 1]]
      scale = pmul(scale, z.d);
    } else {
      E = [z.n, [0], z.d, z.n]; // n·[[1, 0],[Y, 1]], Y = d/n
      scale = pmul(scale, z.n);
    }
    M = [
      padd(pmul(M[0], E[0]), pmul(M[1], E[2])),
      padd(pmul(M[0], E[1]), pmul(M[1], E[3])),
      padd(pmul(M[2], E[0]), pmul(M[3], E[2])),
      padd(pmul(M[2], E[1]), pmul(M[3], E[3])),
    ];
  }
  return { num: scale, den: M[0] };
}

function tidy(num: Poly, den: Poly) {
  num = [...num];
  den = [...den];
  // remove fatores comuns de s (raízes em s = 0 nos dois)
  while (num.length > 1 && den.length > 1 && num[0] === 0 && den[0] === 0) {
    num.shift();
    den.shift();
  }
  const trim = (p: Poly) => {
    while (p.length > 1 && p[p.length - 1] === 0) p.pop();
    return p;
  };
  return { num: trim(num), den: trim(den) };
}

export function analogTF(c: CircuitDef, v: Values): { num: Poly; den: Poly } {
  if (c.special === "twinT") {
    // Duplo T simétrico sem carga: H = (1 + (sRC)²) / (1 + 4sRC + (sRC)²)
    const T = v.R * v.C;
    return { num: [1, 0, T * T], den: [1, 4 * T, T * T] };
  }
  const { num, den } = ladderTF(c.ladder!, v);
  return tidy(num, den);
}

// ---------- catálogo de circuitos ----------
const P = (key: string, kind: Kind, def: number): Param => ({ key, kind, default: def });
const S = (...parts: [Kind, string][]): LadderElement => ({
  pos: "series",
  parts: parts.map(([kind, key]) => ({ kind, key })),
});
const G = (...parts: [Kind, string][]): LadderElement => ({
  pos: "shunt",
  parts: parts.map(([kind, key]) => ({ kind, key })),
});

export const CIRCUITS: CircuitDef[] = [
  {
    id: "rc-lp", family: "RC", response: "lowpass", title: "RC passa-baixas (1ª ordem)",
    howOutput: "R em série, saída sobre C",
    params: [P("R", "R", 1e3), P("C", "C", 100e-9)],
    ladder: [S(["R", "R"]), G(["C", "C"])],
  },
  {
    id: "rc-hp", family: "RC", response: "highpass", title: "RC passa-altas (1ª ordem)",
    howOutput: "C em série, saída sobre R",
    params: [P("C", "C", 100e-9), P("R", "R", 1e3)],
    ladder: [S(["C", "C"]), G(["R", "R"])],
  },
  {
    id: "rc-bp", family: "RC", response: "bandpass", title: "RC passa-faixa (PA + PB em cascata)",
    howOutput: "Estágio passa-altas (C1, R1) seguido de passa-baixas (R2, C2), sem buffer",
    params: [P("C1", "C", 100e-9), P("R1", "R", 4.7e3), P("R2", "R", 47e3), P("C2", "C", 1e-9)],
    ladder: [S(["C", "C1"]), G(["R", "R1"]), S(["R", "R2"]), G(["C", "C2"])],
  },
  {
    id: "rc-bs", family: "RC", response: "bandstop", title: "RC rejeita-faixa (duplo T)",
    howOutput: "Ramo R–R com 2C ao terra, em paralelo com ramo C–C com R/2 ao terra",
    params: [P("R", "R", 10e3), P("C", "C", 16e-9)],
    special: "twinT",
  },
  {
    id: "rl-lp", family: "RL", response: "lowpass", title: "RL passa-baixas (1ª ordem)",
    howOutput: "L em série, saída sobre R",
    params: [P("L", "L", 100e-3), P("R", "R", 1e3)],
    ladder: [S(["L", "L"]), G(["R", "R"])],
  },
  {
    id: "rl-hp", family: "RL", response: "highpass", title: "RL passa-altas (1ª ordem)",
    howOutput: "R em série, saída sobre L",
    params: [P("R", "R", 1e3), P("L", "L", 100e-3)],
    ladder: [S(["R", "R"]), G(["L", "L"])],
  },
  {
    id: "rl-bp", family: "RL", response: "bandpass", title: "RL passa-faixa (PA + PB em cascata)",
    howOutput: "Estágio passa-altas (R1, L1) seguido de passa-baixas (L2, R2), sem buffer",
    params: [P("R1", "R", 100), P("L1", "L", 47e-3), P("L2", "L", 470e-3), P("R2", "R", 10e3)],
    ladder: [S(["R", "R1"]), G(["L", "L1"]), S(["L", "L2"]), G(["R", "R2"])],
  },
  {
    id: "rlc-lp", family: "RLC", response: "lowpass", title: "RLC série passa-baixas (2ª ordem)",
    howOutput: "R e L em série, saída sobre C",
    params: [P("R", "R", 100), P("L", "L", 10e-3), P("C", "C", 2.2e-6)],
    ladder: [S(["R", "R"]), S(["L", "L"]), G(["C", "C"])],
  },
  {
    id: "rlc-hp", family: "RLC", response: "highpass", title: "RLC série passa-altas (2ª ordem)",
    howOutput: "R e C em série, saída sobre L",
    params: [P("R", "R", 100), P("C", "C", 2.2e-6), P("L", "L", 10e-3)],
    ladder: [S(["R", "R"]), S(["C", "C"]), G(["L", "L"])],
  },
  {
    id: "rlc-bp", family: "RLC", response: "bandpass", title: "RLC série passa-faixa (2ª ordem)",
    howOutput: "L e C em série, saída sobre R",
    params: [P("L", "L", 10e-3), P("C", "C", 2.2e-6), P("R", "R", 33)],
    ladder: [S(["L", "L"]), S(["C", "C"]), G(["R", "R"])],
  },
  {
    id: "rlc-bs", family: "RLC", response: "bandstop", title: "RLC série rejeita-faixa (notch)",
    howOutput: "R em série, saída sobre L + C",
    params: [P("R", "R", 47), P("L", "L", 10e-3), P("C", "C", 2.2e-6)],
    ladder: [S(["R", "R"]), G(["L", "L"], ["C", "C"])],
  },
];

export function findCircuit(f: Family, r: ResponseType) {
  return CIRCUITS.find((c) => c.family === f && c.response === r);
}

export const UNAVAILABLE_NOTE: Partial<Record<string, string>> = {
  "RL-bandstop":
    "Não existe uma topologia RL passiva prática de rejeita-faixa (o duplo T com indutores seria inviável). Use o RC duplo T ou o RLC.",
};

// ---------- números característicos ----------
export interface Derived {
  lines: { label: string; value: string }[];
  /** frequência usada no pré-warping da transformação bilinear e no controle deslizante */
  charFreq: number;
}

export function derived(c: CircuitDef, v: Values): Derived {
  const lines: Derived["lines"] = [];
  let charFreq = 1000;
  const twoPi = 2 * Math.PI;
  if (c.special === "twinT") {
    charFreq = 1 / (twoPi * v.R * v.C);
    lines.push({ label: "f₀ (centro do notch)", value: fmtHz(charFreq) });
    lines.push({ label: "Q", value: "0,25 (fixo no duplo T passivo)" });
  } else if (c.family === "RLC") {
    const f0 = 1 / (twoPi * Math.sqrt(v.L * v.C));
    const Q = Math.sqrt(v.L / v.C) / v.R;
    charFreq = f0;
    lines.push({ label: "f₀ = 1/(2π√LC)", value: fmtHz(f0) });
    lines.push({ label: "Q = √(L/C)/R", value: Q.toFixed(2).replace(".", ",") });
    lines.push({ label: "ζ = 1/(2Q)", value: (1 / (2 * Q)).toFixed(3).replace(".", ",") });
    if (c.response === "bandpass" || c.response === "bandstop")
      lines.push({ label: "Largura de banda f₀/Q", value: fmtHz(f0 / Q) });
  } else if (c.params.length === 2) {
    const tau = c.family === "RC" ? v.R * v.C : v.L / v.R;
    charFreq = 1 / (twoPi * tau);
    lines.push({
      label: c.family === "RC" ? "f_c = 1/(2πRC)" : "f_c = R/(2πL)",
      value: fmtHz(charFreq),
    });
    lines.push({ label: "τ", value: fmtSec(tau) });
  } else {
    // cascatas
    const f1 = c.family === "RC" ? 1 / (twoPi * v.R1 * v.C1) : v.R1 / (twoPi * v.L1);
    const f2 = c.family === "RC" ? 1 / (twoPi * v.R2 * v.C2) : v.R2 / (twoPi * v.L2);
    charFreq = Math.sqrt(f1 * f2);
    lines.push({ label: "f_c1 do estágio PA (isolado)", value: fmtHz(f1) });
    lines.push({ label: "f_c2 do estágio PB (isolado)", value: fmtHz(f2) });
  }
  return { lines, charFreq };
}

/** Pontos de −3 dB e pico/vale calculados numericamente na resposta analógica. */
export function measuredPoints(c: CircuitDef, v: Values, fMax: number) {
  const { num, den } = analogTF(c, v);
  const N = 2000;
  const f0 = 5;
  const fs: number[] = [];
  const g: number[] = [];
  for (let i = 0; i < N; i++) {
    const f = f0 * Math.pow(fMax / f0, i / (N - 1));
    fs.push(f);
    g.push(20 * Math.log10(Math.max(analogMag(num, den, f), 1e-12)));
  }
  let iMax = 0;
  let iMin = 0;
  for (let i = 1; i < N; i++) {
    if (g[i] > g[iMax]) iMax = i;
    if (g[i] < g[iMin]) iMin = i;
  }
  const ref = g[iMax] - 3;
  const crossings: number[] = [];
  for (let i = 1; i < N; i++) {
    if ((g[i - 1] - ref) * (g[i] - ref) < 0) {
      const t = (ref - g[i - 1]) / (g[i] - g[i - 1]);
      crossings.push(fs[i - 1] * Math.pow(fs[i] / fs[i - 1], t));
    }
  }
  return { peakDb: g[iMax], peakF: fs[iMax], minDb: g[iMin], minF: fs[iMin], crossings };
}

// ---------- resposta em frequência ----------
function evalPolyC(p: Poly, re: number, im: number): [number, number] {
  // Horner com número complexo
  let a = 0, b = 0;
  for (let i = p.length - 1; i >= 0; i--) {
    const na = a * re - b * im + p[i];
    const nb = a * im + b * re;
    a = na;
    b = nb;
  }
  return [a, b];
}

export function analogMag(num: Poly, den: Poly, f: number) {
  const w = 2 * Math.PI * f;
  const [nr, ni] = evalPolyC(num, 0, w);
  const [dr, di] = evalPolyC(den, 0, w);
  return Math.hypot(nr, ni) / Math.hypot(dr, di);
}

export function digitalMag(b: number[], a: number[], f: number, fs: number) {
  // polinômios em z^-1 (potências crescentes de z^-1)
  const w = (2 * Math.PI * f) / fs;
  const re = Math.cos(w), im = -Math.sin(w); // z^-1
  const [nr, ni] = evalPolyC(b, re, im);
  const [dr, di] = evalPolyC(a, re, im);
  return Math.hypot(nr, ni) / Math.hypot(dr, di);
}

// ---------- transformação bilinear (com pré-warping) ----------
export function bilinear(num: Poly, den: Poly, fs: number, fWarp: number) {
  const N = Math.max(num.length, den.length) - 1;
  let K = 2 * fs;
  if (fWarp > 0 && fWarp < 0.45 * fs) {
    const w = 2 * Math.PI * fWarp;
    K = w / Math.tan(w / (2 * fs));
  }
  const map = (p: Poly) => {
    let out: Poly = new Array(N + 1).fill(0);
    for (let k = 0; k < p.length; k++) {
      if (p[k] === 0) continue;
      // s^k -> K^k (1 - z^-1)^k (1 + z^-1)^(N-k)
      const term = pmul(ppow([1, -1], k), ppow([1, 1], N - k)).map(
        (x) => x * p[k] * Math.pow(K, k),
      );
      out = padd(out, term);
    }
    return out;
  };
  const b = map(num);
  const a = map(den);
  const a0 = a[0];
  return { b: b.map((x) => x / a0), a: a.map((x) => x / a0) };
}

// ---------- formatação / notação de engenharia ----------
const PREFIXES: [number, string][] = [
  [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"],
];

export function fmtEng(x: number, unit = "") {
  if (!isFinite(x) || x === 0) return `0 ${unit}`.trim();
  const ax = Math.abs(x);
  for (const [m, p] of PREFIXES) {
    if (ax >= m * 0.9995) {
      const v = x / m;
      const s = Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
      const clean = s.includes(".") ? s.replace(/\.?0+$/, "") : s;
      return `${clean.replace(".", ",")} ${p}${unit}`;
    }
  }
  return `${x.toExponential(2)} ${unit}`;
}

export const UNIT: Record<Kind, string> = { R: "Ω", L: "H", C: "F" };
export const fmtHz = (f: number) => fmtEng(f, "Hz");
export const fmtSec = (t: number) => fmtEng(t, "s");

/** Aceita "4.7k", "4,7k", "100n", "2.2u", "2.2µ", "10m", "1M", "1e-6", "470 nF"… */
export function parseEng(text: string): number | null {
  const t = text.trim().replace(",", ".").replace(/\s+/g, "").replace(/(Ω|ohm|ohms|H|F)$/i, "");
  const m = t.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)([pnuµmkKMG]?)$/);
  if (!m) return null;
  const mult: Record<string, number> = {
    p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, "": 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9,
  };
  const v = parseFloat(m[1]) * mult[m[2]];
  return v > 0 && isFinite(v) ? v : null;
}
