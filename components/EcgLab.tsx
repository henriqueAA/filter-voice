"use client";

import { useEffect, useMemo, useState } from "react";
import Plot, { Legend } from "./Plot";
import EcgSchematic from "./EcgSchematic";
import { fmtEng, parseEng } from "@/lib/circuits";
import { applyIIR, welchDb } from "@/lib/dsp";
import {
  ECG_FS, RC, StageType, ecgSignal, fcOf, minus3dB, rcStage, stageDigMag, stageMag,
} from "@/lib/ecg";

const C_ORIG = "var(--series-1)";
const C_LP = "var(--series-2)";
const C_HP = "var(--series-3)";
const C_BOTH = "var(--series-4)";
const C_DIG = "var(--text-secondary)";

const fs = ECG_FS;
const nyq = fs / 2;
const NOISE_F = 1000; // tom de ruído presente no arquivo

// valores iniciais: R = 10 kΩ e C calculado para f_c exata
const capFor = (R: number, fc: number) => 1 / (2 * Math.PI * R * fc);
const DEFAULT_LP: RC = { R: 10e3, C: capFor(10e3, 40) };
const DEFAULT_HP: RC = { R: 10e3, C: capFor(10e3, 1) };

const SLIDER: Record<StageType, [number, number]> = { lowpass: [2, 2000], highpass: [0.05, 200] };

const comma = (s: string) => s.replace(".", ",");
const fmtF = (f: number) => (f >= 1 ? fmtEng(f, "Hz") : `${comma(String(+f.toPrecision(3)))} Hz`);
const fmtV = (v: number) => (Math.abs(v) < 1e-12 ? "0" : fmtEng(v, "V"));
const fmtDb = (v: number) => `${comma(v.toFixed(1))} dB`;
const fmtTime = (t: number) =>
  t < 1e-6 ? "0 s" : t < 1 ? `${comma((t * 1000).toFixed(t < 0.01 ? 1 : 0))} ms` : `${comma(t.toFixed(2))} s`;
const fmtFreqTick = (f: number) =>
  f >= 1000 ? `${comma(String(+(f / 1000).toFixed(1)))}k` : f >= 1 || f === 0 ? `${+f.toFixed(0)}` : comma(String(+f.toPrecision(2)));

function Segmented<T extends string>({ options, value, onChange, label }: {
  options: { v: T; label: string }[]; value: T; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} role="radio" aria-checked={o.v === value} className={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Campo com notação de engenharia; só aplica se o texto mudou. */
function EngField({ label, value, format, onCommit }: {
  label: string; value: number; format: (v: number) => string; onCommit: (v: number) => void;
}) {
  const shown = format(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    if (draft.trim() === shown) return;
    const v = parseEng(draft.replace(/\s*hz$/i, ""));
    if (v === null) setDraft(shown);
    else onCommit(v);
  };
  return (
    <label className="param">
      <span>{label}</span>
      <input
        inputMode="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

function StageControls({ type, value, onChange, color }: {
  type: StageType; value: RC; onChange: (v: RC) => void; color: string;
}) {
  const fc = fcOf(value);
  const [lo, hi] = SLIDER[type];
  const toS = (f: number) => (Math.log(f / lo) / Math.log(hi / lo)) * 1000;
  const fromS = (s: number) => lo * Math.pow(hi / lo, s / 1000);
  const setFc = (f: number) => onChange({ ...value, C: capFor(value.R, f) });
  const isLp = type === "lowpass";
  const [r, c] = isLp ? ["R₁", "C₁"] : ["R₂", "C₂"];
  return (
    <section className="card stage" style={{ borderLeftColor: color }}>
      <div className="card-head">
        <h2>{isLp ? "Passa-baixas RC" : "Passa-altas RC"}</h2>
        <span className="meta">{isLp ? `${r} em série, saída sobre ${c}` : `${c} em série, saída sobre ${r}`}</span>
      </div>
      <label className="slider">
        <span>Frequência de corte: <b>{fmtF(fc)}</b></span>
        <input
          type="range" min={0} max={1000}
          value={Math.round(Math.min(1000, Math.max(0, toS(fc))))}
          onChange={(e) => setFc(+(+fromS(+e.target.value).toPrecision(3)))}
        />
      </label>
      <div className="params">
        <EngField label="f_c" value={fc} format={fmtF} onCommit={setFc} />
        <EngField label={r} value={value.R} format={(v) => fmtEng(v, "Ω")} onCommit={(R) => onChange({ ...value, R })} />
        <EngField label={c} value={value.C} format={(v) => fmtEng(v, "F")} onCommit={(C) => onChange({ ...value, C })} />
      </div>
      <p className="hint">
        f_c = 1/(2π{r}{c}) · τ = {fmtEng(value.R * value.C, "s")}. Mudar f_c ajusta {c} mantendo {r}.
      </p>
    </section>
  );
}

export default function EcgLab() {
  const [lp, setLp] = useState<RC>(DEFAULT_LP);
  const [hp, setHp] = useState<RC>(DEFAULT_HP);
  const [zoom, setZoom] = useState(0); // 0 = sinal inteiro, 100 = 20 ms
  const [pos, setPos] = useState(0); // 0..1000
  const [sameScale, setSameScale] = useState(false);
  const [xLog, setXLog] = useState(false);
  const [yDb, setYDb] = useState(false);
  const [fTop, setFTop] = useState(nyq);
  const [nfft, setNfft] = useState(16384);
  const [show, setShow] = useState({ orig: true, lp: false, hp: false, both: true });

  const x = useMemo(() => ecgSignal(), []);
  const lpStage = useMemo(() => rcStage("lowpass", lp, fs), [lp]);
  const hpStage = useMemo(() => rcStage("highpass", hp, fs), [hp]);

  // buffer ideal (ganho 1, impedância de entrada infinita e de saída nula):
  // cada estágio vê fonte ideal e saída em aberto, então H = H_PB · H_PA.
  const yLp = useMemo(() => applyIIR(x, lpStage.dig.b, lpStage.dig.a), [x, lpStage]);
  const yHp = useMemo(() => applyIIR(x, hpStage.dig.b, hpStage.dig.a), [x, hpStage]);
  const yBoth = useMemo(() => applyIIR(yLp, hpStage.dig.b, hpStage.dig.a), [yLp, hpStage]);

  // ---------- janela visível ----------
  const dur = x.length / fs;
  const minView = 0.02;
  const viewDur = dur * Math.pow(minView / dur, zoom / 100);
  const t0 = (dur - viewDur) * (pos / 1000);
  const t1 = t0 + viewDur;
  const s0 = Math.floor(t0 * fs);
  const s1 = Math.min(x.length, Math.ceil(t1 * fs));

  const series = [
    { key: "orig", n: 1, title: "Sinal original", data: x, color: C_ORIG },
    { key: "lp", n: 2, title: `Filtrado pelo passa-baixas (f_c = ${fmtF(lpStage.fc)})`, data: yLp, color: C_LP },
    { key: "hp", n: 3, title: `Filtrado pelo passa-altas (f_c = ${fmtF(hpStage.fc)})`, data: yHp, color: C_HP },
    { key: "both", n: 4, title: "Filtrado por ambos: passa-baixas → buffer → passa-altas", data: yBoth, color: C_BOTH },
  ] as const;

  const ranges = series.map(({ data }) => {
    let mn = Infinity, mx = -Infinity;
    for (let i = s0; i < s1; i++) {
      const v = data[i];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    return [mn, mx] as [number, number];
  });
  const union: [number, number] = [Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1]))];
  const padRange = ([mn, mx]: [number, number]) => {
    const m = Math.max((mx - mn) * 0.08, 1e-6);
    return [mn - m, mx + m] as const;
  };

  // ---------- espectro ----------
  const len = s1 - s0;
  const effNfft = Math.max(256, Math.min(nfft, 2 ** Math.floor(Math.log2(Math.max(len, 2)))));
  const spectra = useMemo(() => {
    const go = (d: Float32Array) => {
      const db = welchDb(d, s0, s1, effNfft);
      db[0] -= 20 * Math.log10(2); // bin DC: welchDb dobra a amplitude (fator de sinal unilateral)
      return db;
    };
    const orig = go(x), lp_ = go(yLp), hp_ = go(yHp), both = go(yBoth);
    const freqs = Array.from(orig, (_, k) => (k * fs) / effNfft);
    return { orig, lp: lp_, hp: hp_, both, freqs };
  }, [x, yLp, yHp, yBoth, s0, s1, effNfft]);

  const fMinLog = 0.1;
  const xMin = xLog ? fMinLog : 0;
  const xMax = fTop;
  const toY = (db: number) => (yDb ? db : Math.pow(10, db / 20));
  const specTraces = series
    .filter((s) => show[s.key])
    .map((s) => ({
      kind: "line" as const,
      name: s.key === "orig" ? "Original" : s.key === "lp" ? "Passa-baixas" : s.key === "hp" ? "Passa-altas" : "Ambos",
      x: spectra.freqs,
      y: Array.from(spectra[s.key], toY),
      color: s.color,
      width: s.key === "orig" ? 1.25 : 1.75,
      alpha: s.key === "orig" ? 0.8 : 1,
    }));
  let specMax = -Infinity;
  for (const tr of specTraces)
    for (let k = 0; k < tr.x.length; k++) if (tr.x[k] >= xMin && tr.x[k] <= xMax) specMax = Math.max(specMax, tr.y[k]);
  if (!isFinite(specMax)) specMax = yDb ? 0 : 1e-3;
  const specTop = yDb ? Math.ceil(specMax / 10) * 10 : specMax * 1.08;
  const specBottom = yDb ? specTop - 100 : 0;

  // ---------- resposta em frequência ----------
  const resp = useMemo(() => {
    const N = 1000;
    const grid: number[] = [];
    for (let i = 0; i < N; i++)
      grid.push(xLog ? fMinLog * Math.pow(fTop / fMinLog, i / (N - 1)) : (fTop * i) / (N - 1));
    for (const f of [lpStage.fc, hpStage.fc]) if (f > grid[0] && f < fTop) grid.push(f);
    grid.sort((a, b) => a - b);
    const mag = { lp: [] as number[], hp: [] as number[], tot: [] as number[], dig: [] as number[] };
    for (const f of grid) {
      const a = stageMag(lpStage, f), b = stageMag(hpStage, f);
      mag.lp.push(a);
      mag.hp.push(b);
      mag.tot.push(a * b);
      mag.dig.push(stageDigMag(lpStage, f, fs) * stageDigMag(hpStage, f, fs));
    }
    let mx = -Infinity;
    for (const v of spectra.orig) mx = Math.max(mx, v);
    // medido: espectro de "ambos" − original, só onde há energia no original
    const meas = Array.from(spectra.orig, (o, k) => (o > mx - 60 ? spectra.both[k] - o : NaN));
    return { grid, mag, meas };
  }, [lpStage, hpStage, xLog, fTop, spectra]);

  const gain = (m: number) => (yDb ? 20 * Math.log10(Math.max(m, 1e-9)) : m);
  const total = (f: number) => stageMag(lpStage, f) * stageMag(hpStage, f);
  const band = useMemo(() => minus3dB(total, 0.005, nyq), [lpStage, hpStage]); // eslint-disable-line react-hooks/exhaustive-deps
  const markers = [
    { x: hpStage.fc, label: `PA ${fmtF(hpStage.fc)}` },
    { x: lpStage.fc, label: `PB ${fmtF(lpStage.fc)}` },
  ];
  const fmtSpecY = yDb ? (v: number) => `${v.toFixed(0)}` : fmtV;

  const reset = () => {
    setLp(DEFAULT_LP);
    setHp(DEFAULT_HP);
  };

  return (
    <main className="lab">
      <header className="lab-header">
        <h1>Filtro passa-faixa em ECG</h1>
        <p>
          Passa-baixas RC e passa-altas RC em série, isolados por um buffer (ampop seguidor de tensão). Ajuste cada
          frequência de corte e veja o ECG ruidoso em cada etapa, no tempo e na frequência.
        </p>
      </header>

      <div className="layout">
        <div className="col-controls">
          <section className="card">
            <h2>Circuito</h2>
            <EcgSchematic lp={lp} hp={hp} />
            <p className="meta">
              O buffer tem impedância de entrada muito alta e de saída muito baixa: o passa-altas não carrega o
              passa-baixas, então H(f) = H<sub>PB</sub>(f) · H<sub>PA</sub>(f) e cada f_c fica exatamente em 1/(2πRC).
            </p>
            <dl className="derived">
              <div>
                <dt>Pontos de −3 dB do conjunto</dt>
                <dd>{band.crossings.length ? band.crossings.map(fmtF).join(" e ") : "—"}</dd>
              </div>
              <div>
                <dt>Ganho máximo do conjunto</dt>
                <dd>{fmtDb(band.peakDb)} em {fmtF(band.peakF)}</dd>
              </div>
              <div>
                <dt>Ganho em {fmtF(NOISE_F)} (tom de ruído)</dt>
                <dd>{fmtDb(20 * Math.log10(total(NOISE_F)))}</dd>
              </div>
            </dl>
            {hpStage.fc >= lpStage.fc && (
              <p className="note">A f_c do passa-altas está acima da do passa-baixas: não sobra faixa de passagem.</p>
            )}
            <button className="btn ghost small" onClick={reset}>Restaurar 1 Hz e 40 Hz</button>
          </section>

          <StageControls type="lowpass" value={lp} onChange={setLp} color={C_LP} />
          <StageControls type="highpass" value={hp} onChange={setHp} color={C_HP} />

          <section className="card">
            <h2>Sinal</h2>
            <p className="meta">
              ECG ruidoso (ecg_ruido.txt) · {fmtTime(dur)} · reamostrado para fs = {fmtEng(fs, "Hz")} (Nyquist{" "}
              {fmtEng(nyq, "Hz")}). Contém oscilação da linha de base abaixo de 1 Hz e um tom de {fmtF(NOISE_F)}.
            </p>
          </section>
        </div>

        <div className="col-plots">
          <section className="card">
            <h2>Domínio do tempo</h2>
            {series.map((s, i) => {
              const [lo, hi] = padRange(sameScale ? union : ranges[i]);
              return (
                <div key={s.key} className="stack-plot">
                  <h3 className="plot-title">
                    <span className="swatch" style={{ background: s.color }} />
                    {s.n} · {s.title}
                  </h3>
                  <Plot
                    ariaLabel={s.title}
                    traces={[{ kind: "wave", name: s.title.split(" (")[0], data: s.data, fs, color: s.color }]}
                    xMin={t0}
                    xMax={t1}
                    yMin={lo}
                    yMax={hi}
                    xLabel={i === series.length - 1 ? "Tempo" : ""}
                    yLabel="Tensão"
                    fmtX={fmtTime}
                    fmtY={fmtV}
                    padLeft={66}
                    height={150}
                  />
                </div>
              );
            })}
            <label className="check">
              <input type="checkbox" checked={sameScale} onChange={(e) => setSameScale(e.target.checked)} />
              Mesma escala vertical nos 4 gráficos
            </label>
            <label className="slider">
              <span>Zoom: janela de <b>{fmtTime(viewDur)}</b></span>
              <input type="range" min={0} max={100} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
            </label>
            <label className="slider">
              <span>Posição: {fmtTime(t0)} – {fmtTime(t1)}</span>
              <input type="range" min={0} max={1000} value={pos} onChange={(e) => setPos(+e.target.value)} disabled={zoom === 0} />
            </label>
            <p className="hint">
              No início, o passa-altas mostra um transitório: C₂ parte descarregado e o sinal tem nível DC de ≈ 2 mV.
              Ele some em alguns τ = R₂C₂.
            </p>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Espectro (FFT) do trecho visível</h2>
              <div className="legend">
                {series.map((s) => (
                  <label key={s.key} className="legend-item check-inline">
                    <input
                      type="checkbox"
                      checked={show[s.key]}
                      onChange={(e) => setShow((v) => ({ ...v, [s.key]: e.target.checked }))}
                    />
                    <span className="swatch" style={{ background: s.color }} />
                    {s.key === "orig" ? "Original" : s.key === "lp" ? "Passa-baixas" : s.key === "hp" ? "Passa-altas" : "Ambos"}
                  </label>
                ))}
              </div>
            </div>
            <Plot
              ariaLabel="Espectro de amplitude do ECG em cada etapa"
              traces={specTraces}
              xMin={xMin}
              xMax={xMax}
              xLog={xLog}
              yMin={specBottom}
              yMax={specTop}
              xLabel="Frequência (Hz)"
              yLabel={yDb ? "dBV" : "Amplitude"}
              fmtX={fmtFreqTick}
              fmtY={fmtSpecY}
              markers={markers}
              padLeft={yDb ? 46 : 66}
              height={260}
            />
            <div className="row wrap tight">
              <Segmented
                label="Escala de frequência"
                options={[{ v: "lin", label: "Linear" }, { v: "log", label: "Log" }]}
                value={xLog ? "log" : "lin"}
                onChange={(v) => setXLog(v === "log")}
              />
              <Segmented
                label="Eixo Y"
                options={[{ v: "v", label: "Volts" }, { v: "db", label: "dB" }]}
                value={yDb ? "db" : "v"}
                onChange={(v) => setYDb(v === "db")}
              />
            </div>
            <div className="row wrap tight">
              <label className="select">
                Faixa
                <select value={fTop} onChange={(e) => setFTop(+e.target.value)}>
                  {[50, 100, 250, nyq].map((f) => (
                    <option key={f} value={f}>
                      {xLog ? "0,1 Hz" : "0"} – {fmtEng(f, "Hz")}{f === nyq ? " (Nyquist)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select">
                N da FFT
                <select value={nfft} onChange={(e) => setNfft(+e.target.value)}>
                  {[1024, 4096, 16384, 65536].map((n) => (
                    <option key={n} value={n}>{n} ({fmtF(fs / n)}/bin)</option>
                  ))}
                </select>
              </label>
            </div>
            <p className="hint">
              Média de Welch com janela de Hann e 50% de sobreposição sobre o trecho mostrado no tempo
              {effNfft < nfft ? ` (trecho curto: N reduzido para ${effNfft}, ${fmtF(fs / effNfft)}/bin)` : ""}. Em
              volts, cada pico vale a amplitude da senoide; o bin em 0 Hz é o nível DC.
            </p>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Resposta em frequência |H(f)|</h2>
              <Legend
                items={[
                  { name: "Passa-baixas", color: C_LP },
                  { name: "Passa-altas", color: C_HP },
                  { name: "Conjunto (teoria)", color: C_BOTH },
                  { name: "Conjunto (digital)", color: C_DIG, dash: true },
                  { name: "Medido: ambos ÷ original", color: C_ORIG },
                ]}
              />
            </div>
            <Plot
              ariaLabel="Resposta em frequência dos filtros"
              traces={[
                { kind: "line", name: "Medido", x: spectra.freqs, y: resp.meas.map((d) => (yDb ? d : Math.pow(10, d / 20))), color: C_ORIG, width: 1, alpha: 0.6 },
                { kind: "line", name: "Passa-baixas", x: resp.grid, y: resp.mag.lp.map(gain), color: C_LP, width: 1.5 },
                { kind: "line", name: "Passa-altas", x: resp.grid, y: resp.mag.hp.map(gain), color: C_HP, width: 1.5 },
                { kind: "line", name: "Conjunto", x: resp.grid, y: resp.mag.tot.map(gain), color: C_BOTH, width: 3 },
                { kind: "line", name: "Digital", x: resp.grid, y: resp.mag.dig.map(gain), color: C_DIG, width: 1.5, dash: [5, 4] },
              ]}
              xMin={xMin}
              xMax={xMax}
              xLog={xLog}
              yMin={yDb ? -60 : 0}
              yMax={yDb ? 6 : 1.1}
              xLabel="Frequência (Hz)"
              yLabel={yDb ? "Ganho (dB)" : "Ganho (V/V)"}
              fmtX={fmtFreqTick}
              fmtY={yDb ? (v) => `${v.toFixed(0)}` : (v) => comma(v.toFixed(2))}
              markers={markers}
              height={260}
            />
            <p className="hint">
              Usa as mesmas escalas do espectro. Em V/V, 0,707 marca o −3 dB. Cada estágio RC é convertido em filtro IIR
              pela transformação bilinear com pré-distorção na sua f_c; a curva medida compara o espectro da saída
              final com o do original.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
