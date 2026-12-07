"use client";

import type { CircuitDef, Kind, Values } from "@/lib/circuits";
import { fmtEng, UNIT } from "@/lib/circuits";

const SYM = 30; // comprimento do corpo do símbolo

/** Desenha um componente horizontal de (0,0) a (len,0). */
export function Symbol({ kind, len }: { kind: Kind; len: number }) {
  const a = (len - SYM) / 2;
  const b = a + SYM;
  let body: React.ReactNode;
  if (kind === "R") {
    const pts = [`${a},0`];
    for (let i = 0; i < 6; i++) pts.push(`${a + (i + 0.5) * (SYM / 6)},${i % 2 ? 6 : -6}`);
    pts.push(`${b},0`);
    body = <polyline points={pts.join(" ")} />;
  } else if (kind === "L") {
    let d = `M${a},0`;
    const r = SYM / 8;
    for (let i = 0; i < 4; i++) d += ` a${r},${r} 0 0 1 ${2 * r},0`;
    body = <path d={d} />;
  } else {
    const m = len / 2;
    body = (
      <>
        <line x1={m - 3} y1={-9} x2={m - 3} y2={9} />
        <line x1={m + 3} y1={-9} x2={m + 3} y2={9} />
      </>
    );
  }
  const leadEnd = kind === "C" ? len / 2 - 3 : a;
  const leadStart = kind === "C" ? len / 2 + 3 : b;
  return (
    <g>
      <line x1={0} y1={0} x2={leadEnd} y2={0} />
      <line x1={leadStart} y1={0} x2={len} y2={0} />
      {body}
    </g>
  );
}

export function Label({ x, y, name, value, anchor = "middle" }: {
  x: number; y: number; name: string; value: string; anchor?: "start" | "middle" | "end";
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} className="sch-label">
      <tspan fontWeight={600}>{name}</tspan>
      <tspan x={x} dy="1.15em">{value}</tspan>
    </text>
  );
}

export function Terminal({ x, y, label, side }: { x: number; y: number; label: string; side: "l" | "r" }) {
  return (
    <g>
      <circle cx={x} cy={y} r={3.5} className="sch-term" />
      <text x={x + (side === "l" ? -8 : 8)} y={y + 4} textAnchor={side === "l" ? "end" : "start"} className="sch-label">
        {label}
      </text>
    </g>
  );
}

export function Ground({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <line x1={x - 9} y1={y} x2={x + 9} y2={y} />
      <line x1={x - 6} y1={y + 4} x2={x + 6} y2={y + 4} />
      <line x1={x - 3} y1={y + 8} x2={x + 3} y2={y + 8} />
    </g>
  );
}

export default function Schematic({ circuit, values }: { circuit: CircuitDef; values: Values }) {
  const val = (key: string, kind: Kind, mult = 1) => fmtEng(values[key] * mult, UNIT[kind]);

  if (circuit.special === "twinT") {
    const yT = 30, yB = 105, xi = 40, xo = 300;
    return (
      <svg viewBox="0 0 360 200" className="schematic" role="img" aria-label="Esquema do filtro duplo T">
        <g className="sch-wire">
          <line x1={xi} y1={yT} x2={xi} y2={yB} />
          <line x1={xo} y1={yT} x2={xo} y2={yB} />
          <line x1={20} y1={(yT + yB) / 2} x2={xi} y2={(yT + yB) / 2} />
          <line x1={xo} y1={(yT + yB) / 2} x2={330} y2={(yT + yB) / 2} />
          <g transform={`translate(${xi},${yT})`}><Symbol kind="R" len={130} /></g>
          <g transform={`translate(${xi + 130},${yT})`}><Symbol kind="R" len={130} /></g>
          <g transform={`translate(${xi},${yB})`}><Symbol kind="C" len={130} /></g>
          <g transform={`translate(${xi + 130},${yB})`}><Symbol kind="C" len={130} /></g>
          <g transform={`translate(${xi + 130},${yT}) rotate(90)`}><Symbol kind="C" len={36} /></g>
          <Ground x={xi + 130} y={yT + 36} />
          <g transform={`translate(${xi + 130},${yB}) rotate(90)`}><Symbol kind="R" len={50} /></g>
          <Ground x={xi + 130} y={yB + 50} />
          <line x1={10} y1={185} x2={10} y2={185} />
        </g>
        <circle cx={xi + 130} cy={yT} r={2.5} className="sch-dot" />
        <circle cx={xi + 130} cy={yB} r={2.5} className="sch-dot" />
        <Label x={xi + 65} y={yT - 18} name="R" value={val("R", "R")} />
        <Label x={xi + 195} y={yT - 18} name="R" value={val("R", "R")} />
        <Label x={xi + 65} y={yB + 20} name="C" value={val("C", "C")} />
        <Label x={xi + 195} y={yB + 20} name="C" value={val("C", "C")} />
        <Label x={xi + 145} y={yT + 14} name="2C" value={val("C", "C", 2)} anchor="start" />
        <Label x={xi + 145} y={yB + 24} name="R/2" value={val("R", "R", 0.5)} anchor="start" />
        <Terminal x={20} y={(yT + yB) / 2} label="Vin" side="l" />
        <Terminal x={330} y={(yT + yB) / 2} label="Vout" side="r" />
      </svg>
    );
  }

  // escada genérica
  const yT = 50, yB = 140, SERIES = 90, GAP = 46;
  let x = 30;
  const parts: React.ReactNode[] = [];
  circuit.ladder!.forEach((el, i) => {
    if (el.pos === "series") {
      const p = el.parts[0];
      parts.push(
        <g key={i}>
          <g transform={`translate(${x},${yT})`} className="sch-wire"><Symbol kind={p.kind} len={SERIES} /></g>
          <Label x={x + SERIES / 2} y={yT - 26} name={p.key} value={val(p.key, p.kind)} />
        </g>,
      );
      x += SERIES;
    } else {
      x += 14;
      const seg = (yB - yT) / el.parts.length;
      parts.push(
        <g key={i}>
          <line x1={x - 14} y1={yT} x2={x} y2={yT} className="sch-wire-line" />
          <circle cx={x} cy={yT} r={2.5} className="sch-dot" />
          {el.parts.map((p, j) => (
            <g key={j}>
              <g transform={`translate(${x},${yT + j * seg}) rotate(90)`} className="sch-wire">
                <Symbol kind={p.kind} len={seg} />
              </g>
              <Label x={x + 14} y={yT + j * seg + seg / 2 - 6} name={p.key} value={val(p.key, p.kind)} anchor="start" />
            </g>
          ))}
          <circle cx={x} cy={yB} r={2.5} className="sch-dot" />
        </g>,
      );
      x += GAP;
    }
  });
  const xo = x + 20;
  const W = xo + 50;
  return (
    <svg viewBox={`0 0 ${W} 170`} className="schematic" role="img" aria-label={`Esquema: ${circuit.howOutput}`}>
      <g className="sch-wire">
        <line x1={x} y1={yT} x2={xo} y2={yT} />
        <line x1={30} y1={yB} x2={xo} y2={yB} />
      </g>
      {parts}
      <Terminal x={30} y={yT} label="+" side="l" />
      <Terminal x={30} y={yB} label="−" side="l" />
      <text x={12} y={(yT + yB) / 2 + 4} className="sch-label" textAnchor="middle">Vin</text>
      <Terminal x={xo} y={yT} label="+" side="r" />
      <Terminal x={xo} y={yB} label="−" side="r" />
      <text x={xo + 22} y={(yT + yB) / 2 + 4} className="sch-label" textAnchor="middle">Vout</text>
    </svg>
  );
}
