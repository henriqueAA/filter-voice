"use client";

import { useEffect, useRef, useState } from "react";

export interface LineTrace {
  kind: "line";
  name: string;
  x: ArrayLike<number>; // crescente
  y: ArrayLike<number>;
  color: string; // pode ser "var(--series-1)"
  width?: number;
  dash?: number[];
  alpha?: number;
  unit?: string;
}

/** Forma de onda: desenha min/máx por pixel (ou a linha, se houver zoom suficiente). */
export interface WaveTrace {
  kind: "wave";
  name: string;
  data: Float32Array;
  fs: number;
  color: string;
  alpha?: number;
}

export type Trace = LineTrace | WaveTrace;

export interface PlotProps {
  traces: Trace[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLog?: boolean;
  xLabel: string;
  yLabel: string;
  fmtX: (x: number) => string;
  fmtY: (y: number) => string;
  markers?: { x: number; label: string }[];
  height?: number;
  /** margem esquerda em px (rótulos do eixo Y mais largos) */
  padLeft?: number;
  ariaLabel: string;
}

const PAD = { l: 46, r: 10, t: 10, b: 30 };

function cssColor(el: Element, c: string) {
  const m = c.match(/^var\((--[^)]+)\)$/);
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || "#888" : c;
}

function niceTicks(min: number, max: number, count: number) {
  const span = max - min;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9 * span; v += step) out.push(+v.toPrecision(12));
  return out;
}

function logTicks(min: number, max: number, width: number) {
  const out: { v: number; major: boolean }[] = [];
  const dense = width > 520;
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
    for (const m of [1, 2, 5]) {
      const v = m * Math.pow(10, e);
      if (v >= min && v <= max && (m === 1 || dense || m === 5 || e < 3)) out.push({ v, major: m === 1 });
    }
  }
  return out;
}

export default function Plot(p: PlotProps) {
  const PL = p.padLeft ?? PAD.l;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null); // posição x em px
  const [size, setSize] = useState({ w: 600, h: p.height ?? 240 });
  const [themeTick, setThemeTick] = useState(0);

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: p.height ?? 240 }));
    ro.observe(el);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => setThemeTick((t) => t + 1);
    mq.addEventListener("change", onTheme);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", onTheme);
    };
  }, [p.height]);

  const W = size.w, H = size.h;
  const pw = W - PL - PAD.r, ph = H - PAD.t - PAD.b;
  const xToPx = (x: number) =>
    PL +
    (p.xLog
      ? (Math.log(x / p.xMin) / Math.log(p.xMax / p.xMin)) * pw
      : ((x - p.xMin) / (p.xMax - p.xMin)) * pw);
  const pxToX = (px: number) => {
    const t = (px - PL) / pw;
    return p.xLog ? p.xMin * Math.pow(p.xMax / p.xMin, t) : p.xMin + t * (p.xMax - p.xMin);
  };
  const yToPx = (y: number) => PAD.t + (1 - (y - p.yMin) / (p.yMax - p.yMin)) * ph;

  useEffect(() => {
    const cv = canvas.current!;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + "px";
    cv.style.height = H + "px";
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const grid = cssColor(cv, "var(--grid)");
    const axisText = cssColor(cv, "var(--text-secondary)");
    g.font = "11px system-ui, sans-serif";
    g.lineWidth = 1;

    // grade Y
    g.textAlign = "right";
    g.textBaseline = "middle";
    for (const v of niceTicks(p.yMin, p.yMax, Math.max(3, Math.floor(ph / 40)))) {
      const y = Math.round(yToPx(v)) + 0.5;
      g.strokeStyle = grid;
      g.beginPath();
      g.moveTo(PL, y);
      g.lineTo(W - PAD.r, y);
      g.stroke();
      g.fillStyle = axisText;
      g.fillText(p.fmtY(v), PL - 6, y);
    }
    // grade X
    g.textAlign = "center";
    g.textBaseline = "top";
    const xt = p.xLog
      ? logTicks(p.xMin, p.xMax, pw)
      : niceTicks(p.xMin, p.xMax, Math.max(3, Math.floor(pw / 80))).map((v) => ({ v, major: true }));
    let lastLabel = -Infinity;
    for (const { v, major } of xt) {
      const x = Math.round(xToPx(v)) + 0.5;
      g.strokeStyle = grid;
      g.globalAlpha = major ? 1 : 0.5;
      g.beginPath();
      g.moveTo(x, PAD.t);
      g.lineTo(x, PAD.t + ph);
      g.stroke();
      g.globalAlpha = 1;
      const label = p.fmtX(v);
      const w = g.measureText(label).width;
      if (x - w / 2 > lastLabel + 6) {
        g.fillStyle = axisText;
        g.fillText(label, x, PAD.t + ph + 6);
        lastLabel = x + w / 2;
      }
    }

    g.save();
    g.beginPath();
    g.rect(PL, PAD.t, pw, ph);
    g.clip();

    for (const tr of p.traces) {
      g.strokeStyle = g.fillStyle = cssColor(cv, tr.color);
      g.globalAlpha = tr.alpha ?? 1;
      if (tr.kind === "line") {
        g.lineWidth = tr.width ?? 2;
        g.lineJoin = "round";
        g.setLineDash(tr.dash ?? []);
        g.beginPath();
        let started = false;
        for (let i = 0; i < tr.x.length; i++) {
          const xv = tr.x[i];
          if (xv < p.xMin || xv > p.xMax) continue;
          if (!isFinite(tr.y[i])) {
            started = false; // interrompe a linha em lacunas
            continue;
          }
          const X = xToPx(xv), Y = yToPx(tr.y[i]);
          if (!started) {
            g.moveTo(X, Y);
            started = true;
          } else g.lineTo(X, Y);
        }
        g.stroke();
        g.setLineDash([]);
      } else {
        const s0 = p.xMin * tr.fs, s1 = p.xMax * tr.fs;
        const spp = (s1 - s0) / pw;
        if (spp > 2) {
          for (let px = 0; px < pw; px++) {
            const a = Math.max(0, Math.floor(s0 + px * spp));
            const b = Math.min(tr.data.length, Math.floor(s0 + (px + 1) * spp));
            if (b <= a) continue;
            let mn = Infinity, mx = -Infinity;
            for (let i = a; i < b; i++) {
              const v = tr.data[i];
              if (v < mn) mn = v;
              if (v > mx) mx = v;
            }
            const y1 = yToPx(mx), y2 = yToPx(mn);
            g.fillRect(PL + px, y1, 1, Math.max(1, y2 - y1));
          }
        } else {
          g.lineWidth = 1.5;
          g.beginPath();
          const a = Math.max(0, Math.floor(s0)), b = Math.min(tr.data.length - 1, Math.ceil(s1));
          for (let i = a; i <= b; i++) {
            const X = xToPx(i / tr.fs), Y = yToPx(tr.data[i]);
            if (i === a) g.moveTo(X, Y);
            else g.lineTo(X, Y);
          }
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }

    // marcadores verticais
    (p.markers ?? []).forEach((m, mi) => {
      if (m.x < p.xMin || m.x > p.xMax) return;
      const x = Math.round(xToPx(m.x)) + 0.5;
      g.strokeStyle = axisText;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(x, PAD.t);
      g.lineTo(x, PAD.t + ph);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = axisText;
      g.textAlign = x > W - 80 ? "right" : "left";
      g.textBaseline = "top";
      g.fillText(m.label, x + (x > W - 80 ? -4 : 4), PAD.t + 2 + mi * 14);
    });

    // mira
    if (hover !== null) {
      g.strokeStyle = cssColor(cv, "var(--text-primary)");
      g.globalAlpha = 0.5;
      g.beginPath();
      g.moveTo(hover + 0.5, PAD.t);
      g.lineTo(hover + 0.5, PAD.t + ph);
      g.stroke();
      g.globalAlpha = 1;
    }
    g.restore();

    // eixos
    g.strokeStyle = axisText;
    g.beginPath();
    g.moveTo(PL + 0.5, PAD.t);
    g.lineTo(PL + 0.5, PAD.t + ph + 0.5);
    g.lineTo(W - PAD.r, PAD.t + ph + 0.5);
    g.stroke();
    // rótulo do eixo Y
    g.save();
    g.translate(11, PAD.t + ph / 2);
    g.rotate(-Math.PI / 2);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = axisText;
    g.fillText(p.yLabel, 0, 0);
    g.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, W, H, hover, themeTick]);

  // valores sob o cursor
  let tip: { x: string; rows: { name: string; color: string; v: string }[]; left: number } | null = null;
  if (hover !== null) {
    const xv = pxToX(hover);
    const rows = p.traces.map((tr) => {
      let v = NaN;
      if (tr.kind === "line") {
        let lo = 0, hi = tr.x.length - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (tr.x[mid] < xv) lo = mid;
          else hi = mid;
        }
        v = Math.abs(tr.x[lo] - xv) < Math.abs(tr.x[hi] - xv) ? tr.y[lo] : tr.y[hi];
      } else {
        const i = Math.round(xv * tr.fs);
        if (i >= 0 && i < tr.data.length) v = tr.data[i];
      }
      return { name: tr.name, color: tr.color, v: isFinite(v) ? p.fmtY(v) : "—" };
    });
    tip = { x: p.fmtX(xv), rows, left: hover };
  }

  const onMove = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    setHover(px >= PL && px <= W - PAD.r ? px : null);
  };

  return (
    <div className="plot" ref={wrap}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={p.ariaLabel}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      />
      <div className="plot-xlabel">{p.xLabel}</div>
      {tip && (
        <div
          className="tooltip"
          style={tip.left > W / 2 ? { right: W - tip.left + 10 } : { left: tip.left + 10 }}
        >
          <div className="tooltip-x">{tip.x}</div>
          {tip.rows.map((r) => (
            <div key={r.name} className="tooltip-row">
              <span className="swatch" style={{ background: r.color }} />
              <span>{r.name}</span>
              <b>{r.v}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { name: string; color: string; dash?: boolean }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.name} className="legend-item">
          <span className={i.dash ? "swatch dash" : "swatch"} style={{ background: i.color, color: i.color }} />
          {i.name}
        </span>
      ))}
    </div>
  );
}
