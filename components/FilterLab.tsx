"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Plot, { Legend } from "./Plot";
import Schematic from "./Schematic";
import {
  CIRCUITS, Family, RESPONSE_LABEL, ResponseType, UNAVAILABLE_NOTE, UNIT, Values,
  analogMag, analogTF, bilinear, derived, digitalMag, findCircuit, fmtEng, fmtHz,
  measuredPoints, parseEng,
} from "@/lib/circuits";
import { applyIIR, demoVoice, encodeWav, mixToMono, peakAbs, rms, welchDb } from "@/lib/dsp";

interface Signal {
  data: Float32Array;
  fs: number;
  name: string;
}

const C_ORIG = "var(--series-1)";
const C_FILT = "var(--series-2)";
const C_THEO = "var(--series-3)";

const FAMILIES: Family[] = ["RC", "RL", "RLC"];
const RESPONSES: ResponseType[] = ["lowpass", "highpass", "bandpass", "bandstop"];

const defaultsFor = () =>
  Object.fromEntries(
    CIRCUITS.map((c) => [c.id, Object.fromEntries(c.params.map((p) => [p.key, p.default]))]),
  ) as Record<string, Values>;

const fmtDb = (v: number) => `${v.toFixed(1).replace(".", ",")} dB`;
const fmtTime = (t: number) =>
  t < 1e-6 ? "0 ms" : t < 1 ? `${(t * 1000).toFixed(t < 0.01 ? 1 : 0).replace(".", ",")} ms` : `${t.toFixed(2).replace(".", ",")} s`;
const fmtFreqTick = (f: number) => (f >= 1000 ? `${+(f / 1000).toFixed(1)}k` : `${+f.toFixed(0)}`);

function Segmented<T extends string>({ options, value, onChange, label, disabled }: {
  options: { v: T; label: string }[]; value: T; onChange: (v: T) => void; label: string;
  disabled?: (v: T) => boolean;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={o.v === value}
          className={o.v === value ? "on" : ""}
          onClick={() => onChange(o.v)}
          data-muted={disabled?.(o.v) ? "1" : undefined}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function FilterLab() {
  const [signal, setSignal] = useState<Signal | null>(null);
  const [family, setFamily] = useState<Family>("RC");
  const [response, setResponse] = useState<ResponseType>("lowpass");
  const [allValues, setAllValues] = useState<Record<string, Values>>(defaultsFor);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [zoom, setZoom] = useState(0); // 0 = sinal inteiro, 100 = 5 ms
  const [pos, setPos] = useState(0); // 0..1000
  const [nfft, setNfft] = useState(4096);
  const [xLog, setXLog] = useState(true);
  const [showOrig, setShowOrig] = useState(true);
  const [showFilt, setShowFilt] = useState(true);
  const [matchRms, setMatchRms] = useState(false);
  const [onlyWindow, setOnlyWindow] = useState(false);
  const [playing, setPlaying] = useState<"orig" | "filt" | null>(null);
  const [recording, setRecording] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const getCtx = () => {
    if (!ctxRef.current) ctxRef.current = new AudioContext();
    return ctxRef.current;
  };

  // sinal de demonstração ao abrir
  useEffect(() => {
    setSignal({ data: demoVoice(44100), fs: 44100, name: "Demonstração: /a/ – /s/ – /i/ sintéticos" });
  }, []);

  const circuit = findCircuit(family, response);
  const values = circuit ? allValues[circuit.id] : null;

  // sincroniza os campos de texto com os valores
  useEffect(() => {
    if (!circuit || !values) return;
    setDrafts(Object.fromEntries(circuit.params.map((p) => [p.key, fmtEng(values[p.key], UNIT[p.kind])])));
  }, [circuit, values]);

  const setValues = (v: Values) => circuit && setAllValues((a) => ({ ...a, [circuit.id]: v }));

  const fs = signal?.fs ?? 44100;
  const nyq = fs / 2;

  const model = useMemo(() => {
    if (!circuit || !values) return null;
    const tf = analogTF(circuit, values);
    const d = derived(circuit, values);
    const dig = bilinear(tf.num, tf.den, fs, d.charFreq);
    const pts = measuredPoints(circuit, values, Math.min(nyq, 40000));
    return { tf, d, dig, pts };
  }, [circuit, values, fs, nyq]);

  const filtered = useMemo(() => {
    if (!signal || !model) return null;
    return applyIIR(signal.data, model.dig.b, model.dig.a);
  }, [signal, model]);

  // janela visível
  const dur = signal ? signal.data.length / signal.fs : 1;
  const minView = Math.min(dur, 0.005);
  const viewDur = dur * Math.pow(minView / dur, zoom / 100);
  const t0 = (dur - viewDur) * (pos / 1000);
  const t1 = t0 + viewDur;

  const spectra = useMemo(() => {
    if (!signal || !filtered) return null;
    const s = Math.floor(t0 * signal.fs);
    const e = Math.min(signal.data.length, Math.ceil(t1 * signal.fs));
    const orig = welchDb(signal.data, s, e, nfft);
    const filt = welchDb(filtered, s, e, nfft);
    const freqs = Array.from(orig, (_, k) => (k * signal.fs) / nfft);
    return { orig, filt, freqs };
  }, [signal, filtered, t0, t1, nfft]);

  const fMin = 20;
  const response_ = useMemo(() => {
    if (!model || !spectra) return null;
    const N = 800;
    const grid: number[] = [];
    for (let i = 0; i < N; i++)
      grid.push(xLog ? fMin * Math.pow(nyq / fMin, i / (N - 1)) : fMin + ((nyq - fMin) * i) / (N - 1));
    // inclui os pontos notáveis para não "perder" o fundo de um notch estreito
    for (const fx of [model.d.charFreq, model.pts.minF, model.pts.peakF]) if (fx > fMin && fx < nyq) grid.push(fx);
    grid.sort((a, b) => a - b);
    const f: number[] = [], an: number[] = [], dg: number[] = [];
    for (const fr of grid) {
      f.push(fr);
      an.push(20 * Math.log10(Math.max(analogMag(model.tf.num, model.tf.den, fr), 1e-9)));
      dg.push(20 * Math.log10(Math.max(digitalMag(model.dig.b, model.dig.a, fr, fs), 1e-9)));
    }
    // resposta medida = espectro depois − antes, só onde há energia no original
    let mx = -Infinity;
    for (const v of spectra.orig) mx = Math.max(mx, v);
    const meas = Array.from(spectra.orig, (o, k) => (o > mx - 60 ? spectra.filt[k] - o : NaN));
    return { f, an, dg, meas };
  }, [model, spectra, xLog, nyq, fs]);

  const peaks = useMemo(() => {
    if (!signal || !filtered) return null;
    return { po: peakAbs(signal.data), pf: peakAbs(filtered), ro: rms(signal.data), rf: rms(filtered) };
  }, [signal, filtered]);

  // ---------- áudio ----------
  const stop = useCallback(() => {
    try {
      srcRef.current?.stop();
    } catch {}
    srcRef.current = null;
    setPlaying(null);
  }, []);

  const play = (which: "orig" | "filt") => {
    if (!signal || !filtered || !peaks) return;
    stop();
    const ctx = getCtx();
    ctx.resume();
    const src = which === "orig" ? signal.data : filtered;
    const s = onlyWindow ? Math.floor(t0 * signal.fs) : 0;
    const e = onlyWindow ? Math.ceil(t1 * signal.fs) : src.length;
    let gain = 1;
    if (which === "filt" && matchRms && peaks.rf > 0) gain = peaks.ro / peaks.rf;
    const peak = (which === "orig" ? peaks.po : peaks.pf) * gain;
    if (peak > 0.99) gain *= 0.99 / peak; // evita clipping
    const buf = ctx.createBuffer(1, Math.max(1, e - s), signal.fs);
    const ch = buf.getChannelData(0);
    for (let i = s; i < e; i++) ch[i - s] = src[i] * gain;
    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.connect(ctx.destination);
    node.onended = () => {
      if (srcRef.current === node) {
        srcRef.current = null;
        setPlaying(null);
      }
    };
    node.start();
    srcRef.current = node;
    setPlaying(which);
  };

  const download = () => {
    if (!signal || !filtered || !peaks || !circuit) return;
    let g = 1;
    if (peaks.pf > 0.99) g = 0.99 / peaks.pf;
    const out = g === 1 ? filtered : filtered.map((v) => v * g);
    const url = URL.createObjectURL(encodeWav(out, signal.fs));
    const a = document.createElement("a");
    a.href = url;
    a.download = `filtrado-${circuit.id}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const loadArrayBuffer = async (ab: ArrayBuffer, name: string) => {
    try {
      const buf = await getCtx().decodeAudioData(ab);
      stop();
      setSignal({ data: mixToMono(buf), fs: buf.sampleRate, name });
      setZoom(0);
      setPos(0);
      setMsg(buf.numberOfChannels > 1 ? "Áudio estéreo convertido para mono (média dos canais)." : null);
    } catch {
      setMsg("Não consegui decodificar esse arquivo. Tente WAV, MP3, OGG ou M4A.");
    }
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) await loadArrayBuffer(await f.arrayBuffer(), f.name);
    e.target.value = "";
  };

  const toggleRecord = async () => {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => chunks.push(ev.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: rec.mimeType });
        await loadArrayBuffer(await blob.arrayBuffer(), "Gravação do microfone");
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
      setMsg(null);
    } catch {
      setMsg("Sem acesso ao microfone (permissão negada ou indisponível nesta página).");
    }
  };

  // ---------- componentes ----------
  const commit = (key: string) => {
    if (!values) return;
    const v = parseEng(drafts[key] ?? "");
    if (v === null) {
      setDrafts((d) => ({ ...d, [key]: fmtEng(values[key], UNIT[circuit!.params.find((p) => p.key === key)!.kind]) }));
      return;
    }
    setValues({ ...values, [key]: v });
  };

  const setCharFreq = (target: number) => {
    if (!circuit || !values || !model) return;
    const k = model.d.charFreq / target; // escala todos os L e C
    const nv: Values = { ...values };
    for (const p of circuit.params) if (p.kind !== "R") nv[p.key] = values[p.key] * k;
    setValues(nv);
  };

  const sliderFromF = (f: number) => (Math.log(f / 20) / Math.log(20000 / 20)) * 1000;
  const fFromSlider = (s: number) => 20 * Math.pow(1000, s / 1000);

  // ---------- render ----------
  const specTop = spectra ? Math.ceil(Math.max(...spectra.orig, ...spectra.filt) / 10) * 10 : 0;
  const respTop = response_ ? Math.max(6, Math.ceil((Math.max(...response_.an) + 3) / 6) * 6) : 6;
  const tPeak = peaks ? Math.max(peaks.po, peaks.pf, 0.01) * 1.05 : 1;
  const unavailable = !circuit ? UNAVAILABLE_NOTE[`${family}-${response}`] : null;

  const pointsText = (() => {
    if (!model) return [];
    const p = model.pts;
    const out: { label: string; value: string }[] = [];
    if (p.crossings.length) out.push({ label: "Pontos de −3 dB (calculados)", value: p.crossings.map(fmtHz).join(" e ") });
    if (p.peakDb > 0.05) out.push({ label: "Pico de ganho", value: `+${fmtDb(p.peakDb)} em ${fmtHz(p.peakF)}` });
    if (response === "bandstop") out.push({ label: "Atenuação máxima", value: `${fmtDb(p.minDb)} em ${fmtHz(p.minF)}` });
    if (response === "bandpass" && p.peakDb < -0.05)
      out.push({ label: "Ganho máximo", value: `${fmtDb(p.peakDb)} em ${fmtHz(p.peakF)}` });
    return out;
  })();

  return (
    <main className="lab">
      <header className="lab-header">
        <h1>Filtros passivos em voz</h1>
        <p>
          Carregue ou grave uma voz, escolha um circuito RC, RL ou RLC e compare o sinal e o espectro
          antes e depois do filtro.
        </p>
      </header>

      <div className="layout">
        <div className="col-controls">
          <section className="card">
            <h2>Sinal</h2>
            <div className="row wrap">
              <button className="btn" onClick={() => fileRef.current?.click()}>Carregar áudio</button>
              <input ref={fileRef} type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac" hidden onChange={onFile} />
              <button className={recording ? "btn danger" : "btn"} onClick={toggleRecord}>
                {recording ? "■ Parar gravação" : "● Gravar"}
              </button>
              <button
                className="btn ghost"
                onClick={() => {
                  stop();
                  setSignal({ data: demoVoice(44100), fs: 44100, name: "Demonstração: /a/ – /s/ – /i/ sintéticos" });
                }}
              >
                Demo
              </button>
            </div>
            {signal && (
              <p className="meta">
                {signal.name}
                <br />
                {fmtTime(dur)} · fs = {fmtEng(signal.fs, "Hz")} · Nyquist {fmtEng(signal.fs / 2, "Hz")}
              </p>
            )}
            {msg && <p className="note">{msg}</p>}
            <div className="row wrap">
              <button className="btn play-orig" onClick={() => (playing === "orig" ? stop() : play("orig"))} disabled={!signal}>
                {playing === "orig" ? "■" : "▶"} Original
              </button>
              <button className="btn play-filt" onClick={() => (playing === "filt" ? stop() : play("filt"))} disabled={!filtered}>
                {playing === "filt" ? "■" : "▶"} Filtrado
              </button>
              <button className="btn ghost" onClick={download} disabled={!filtered}>Baixar WAV</button>
            </div>
            <label className="check">
              <input type="checkbox" checked={onlyWindow} onChange={(e) => setOnlyWindow(e.target.checked)} />
              Tocar só o trecho visível
            </label>
            <label className="check">
              <input type="checkbox" checked={matchRms} onChange={(e) => setMatchRms(e.target.checked)} />
              Igualar volume (RMS) do filtrado ao original
            </label>
            {peaks && (
              <p className="meta">
                Nível RMS: original {fmtDb(20 * Math.log10(peaks.ro + 1e-12))}FS · filtrado{" "}
                {fmtDb(20 * Math.log10(peaks.rf + 1e-12))}FS
                {peaks.pf > 0.99 && " · saída com pico > 0 dBFS (reduzida na reprodução para não clipar)"}
              </p>
            )}
          </section>

          <section className="card">
            <h2>Circuito</h2>
            <Segmented
              label="Família"
              options={FAMILIES.map((f) => ({ v: f, label: f }))}
              value={family}
              onChange={setFamily}
            />
            <Segmented
              label="Tipo de resposta"
              options={RESPONSES.map((r) => ({ v: r, label: RESPONSE_LABEL[r] }))}
              value={response}
              onChange={setResponse}
              disabled={(r) => !findCircuit(family, r)}
            />
            {unavailable && <p className="note">{unavailable}</p>}
            {circuit && values && model && (
              <>
                <h3>{circuit.title}</h3>
                <p className="meta">{circuit.howOutput}</p>
                <Schematic circuit={circuit} values={values} />
                <div className="params">
                  {circuit.params.map((p) => (
                    <label key={p.key} className="param">
                      <span>{p.key}</span>
                      <input
                        inputMode="text"
                        value={drafts[p.key] ?? ""}
                        onChange={(e) => setDrafts((d) => ({ ...d, [p.key]: e.target.value }))}
                        onBlur={() => commit(p.key)}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      />
                    </label>
                  ))}
                </div>
                <p className="hint">Aceita notação de engenharia: 4.7k, 100n, 2,2u, 10m (mili), 1M (mega).</p>
                <label className="slider">
                  <span>
                    Deslocar frequência: <b>{fmtHz(model.d.charFreq)}</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(sliderFromF(Math.min(20000, Math.max(20, model.d.charFreq))))}
                    onChange={(e) => setCharFreq(fFromSlider(+e.target.value))}
                  />
                  <small>Escala todos os L e C mantendo os R (o Q não muda).</small>
                </label>
                <dl className="derived">
                  {[...model.d.lines, ...pointsText].map((l) => (
                    <div key={l.label}>
                      <dt>{l.label}</dt>
                      <dd>{l.value}</dd>
                    </div>
                  ))}
                </dl>
                <button className="btn ghost small" onClick={() => setValues(Object.fromEntries(circuit.params.map((p) => [p.key, p.default])))}>
                  Restaurar valores padrão
                </button>
              </>
            )}
          </section>
        </div>

        <div className="col-plots">
          <section className="card">
            <div className="card-head">
              <h2>Domínio do tempo</h2>
              <Legend items={[{ name: "Original", color: C_ORIG }, { name: "Filtrado", color: C_FILT }]} />
            </div>
            {signal && filtered && (
              <Plot
                ariaLabel="Forma de onda original e filtrada"
                traces={[
                  ...(showOrig ? [{ kind: "wave" as const, name: "Original", data: signal.data, fs: signal.fs, color: C_ORIG, alpha: showFilt ? 0.55 : 1 }] : []),
                  ...(showFilt ? [{ kind: "wave" as const, name: "Filtrado", data: filtered, fs: signal.fs, color: C_FILT, alpha: 0.85 }] : []),
                ]}
                xMin={t0}
                xMax={t1}
                yMin={-tPeak}
                yMax={tPeak}
                xLabel="Tempo"
                yLabel="Amplitude"
                fmtX={fmtTime}
                fmtY={(v) => v.toFixed(2).replace(".", ",")}
                height={220}
              />
            )}
            <div className="row wrap tight">
              <label className="check">
                <input type="checkbox" checked={showOrig} onChange={(e) => setShowOrig(e.target.checked)} /> Original
              </label>
              <label className="check">
                <input type="checkbox" checked={showFilt} onChange={(e) => setShowFilt(e.target.checked)} /> Filtrado
              </label>
            </div>
            <label className="slider">
              <span>Zoom: janela de <b>{fmtTime(viewDur)}</b></span>
              <input type="range" min={0} max={100} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
            </label>
            <label className="slider">
              <span>Posição: {fmtTime(t0)} – {fmtTime(t1)}</span>
              <input type="range" min={0} max={1000} value={pos} onChange={(e) => setPos(+e.target.value)} disabled={zoom === 0} />
            </label>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Espectro (FFT) do trecho visível</h2>
              <Legend items={[{ name: "Antes", color: C_ORIG }, { name: "Depois", color: C_FILT }]} />
            </div>
            {spectra && (
              <Plot
                ariaLabel="Espectro de magnitude antes e depois do filtro"
                traces={[
                  { kind: "line", name: "Antes", x: spectra.freqs, y: spectra.orig, color: C_ORIG, width: 1.5 },
                  { kind: "line", name: "Depois", x: spectra.freqs, y: spectra.filt, color: C_FILT, width: 1.5 },
                ]}
                xMin={xLog ? fMin : 0}
                xMax={nyq}
                xLog={xLog}
                yMin={specTop - 100}
                yMax={specTop}
                xLabel="Frequência (Hz)"
                yLabel="dBFS"
                fmtX={(f) => (f < 1 ? "0" : xLog ? fmtFreqTick(f) : fmtFreqTick(f))}
                fmtY={(v) => `${v.toFixed(0)}`}
                markers={model ? [{ x: model.d.charFreq, label: fmtHz(model.d.charFreq) }] : []}
                height={240}
              />
            )}
            <div className="row wrap tight">
              <Segmented
                label="Escala de frequência"
                options={[{ v: "log", label: "Log" }, { v: "lin", label: "Linear" }]}
                value={xLog ? "log" : "lin"}
                onChange={(v) => setXLog(v === "log")}
              />
              <label className="select">
                N da FFT
                <select value={nfft} onChange={(e) => setNfft(+e.target.value)}>
                  {[512, 1024, 2048, 4096, 8192, 16384].map((n) => (
                    <option key={n} value={n}>{n} ({fmtEng(fs / n, "Hz")}/bin)</option>
                  ))}
                </select>
              </label>
            </div>
            <p className="hint">Média de Welch com janela de Hann e 50% de sobreposição sobre o trecho mostrado no gráfico do tempo.</p>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Resposta em frequência |H(f)|</h2>
              <Legend
                items={[
                  { name: "Circuito (teoria)", color: C_THEO },
                  { name: "Filtro digital", color: C_FILT, dash: true },
                  { name: "Medido: depois − antes", color: C_ORIG },
                ]}
              />
            </div>
            {response_ && (
              <Plot
                ariaLabel="Resposta em frequência do circuito"
                traces={[
                  { kind: "line", name: "Teoria", x: response_.f, y: response_.an, color: C_THEO, width: 3 },
                  { kind: "line", name: "Medido", x: spectra!.freqs, y: response_.meas, color: C_ORIG, width: 1, alpha: 0.8 },
                  { kind: "line", name: "Digital", x: response_.f, y: response_.dg, color: C_FILT, width: 1.5, dash: [5, 4] },
                ]}
                xMin={xLog ? fMin : 0}
                xMax={nyq}
                xLog={xLog}
                yMin={-60}
                yMax={respTop}
                xLabel="Frequência (Hz)"
                yLabel="Ganho (dB)"
                fmtX={(f) => (f < 1 ? "0" : fmtFreqTick(f))}
                fmtY={(v) => `${v.toFixed(0)}`}
                markers={model ? [{ x: model.d.charFreq, label: fmtHz(model.d.charFreq) }] : []}
                height={240}
              />
            )}
            <p className="hint">
              A curva medida (espectro depois ÷ antes) confirma o filtro na prática. Modelo: fonte ideal e saída sem carga. O H(s) do circuito é convertido em filtro IIR pela
              transformação bilinear com pré-distorção na frequência característica: teoria e digital
              coincidem na faixa da voz e se afastam só perto de Nyquist (compressão de frequência da
              bilinear).
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
