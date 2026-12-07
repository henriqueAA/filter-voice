"use client";

import { fmtEng } from "@/lib/circuits";
import type { RC } from "@/lib/ecg";
import { Label, Symbol as Part, Terminal } from "./Schematic";

/** Passa-baixas RC → seguidor de tensão (ampop, ganho 1) → passa-altas RC. */
export default function EcgSchematic({ lp, hp }: { lp: RC; hp: RC }) {
  const yT = 50, yB = 150;
  const xIn = 30, xR1 = 30, xC1 = 134;
  const xA = 196, xAo = 252; // entradas e saída do ampop
  const yPlus = yT, yMinus = yT + 24, yOut = yT + 12;
  const xC2 = 276, xR2 = 380, xo = 424;
  const W = xo + 46;
  const SER = 90;

  return (
    <svg viewBox={`0 0 ${W} 186`} className="schematic" role="img"
      aria-label="Esquema: passa-baixas RC, buffer com ampop de ganho unitário e passa-altas RC em série">
      <g className="sch-wire">
        {/* passa-baixas: R1 em série, C1 em derivação */}
        <g transform={`translate(${xR1},${yT})`}><Part kind="R" len={SER} /></g>
        <line x1={xR1 + SER} y1={yT} x2={xA} y2={yT} />
        <g transform={`translate(${xC1},${yT}) rotate(90)`}><Part kind="C" len={yB - yT} /></g>

        {/* ampop como seguidor de tensão */}
        <polygon points={`${xA},${yT - 18} ${xA},${yT + 42} ${xAo},${yOut}`} />
        <line x1={xAo} y1={yOut} x2={xC2 - 8} y2={yOut} />
        <line x1={xC2 - 8} y1={yOut} x2={xC2 - 8} y2={yT} />
        <line x1={xC2 - 8} y1={yT} x2={xC2} y2={yT} />
        <polyline points={`${xAo + 10},${yOut} ${xAo + 10},${yT + 58} ${xA - 14},${yT + 58} ${xA - 14},${yMinus} ${xA},${yMinus}`} />

        {/* passa-altas: C2 em série, R2 em derivação */}
        <g transform={`translate(${xC2},${yT})`}><Part kind="C" len={SER} /></g>
        <line x1={xC2 + SER} y1={yT} x2={xo} y2={yT} />
        <g transform={`translate(${xR2},${yT}) rotate(90)`}><Part kind="R" len={yB - yT} /></g>

        <line x1={xIn} y1={yB} x2={xo} y2={yB} />
      </g>

      <circle cx={xC1} cy={yT} r={2.5} className="sch-dot" />
      <circle cx={xC1} cy={yB} r={2.5} className="sch-dot" />
      <circle cx={xAo + 10} cy={yOut} r={2.5} className="sch-dot" />
      <circle cx={xR2} cy={yT} r={2.5} className="sch-dot" />
      <circle cx={xR2} cy={yB} r={2.5} className="sch-dot" />
      <text x={xA + 5} y={yPlus + 4} className="sch-label sch-sign">+</text>
      <text x={xA + 5} y={yMinus + 4} className="sch-label sch-sign">−</text>

      <Label x={xR1 + SER / 2} y={yT - 26} name="R₁" value={fmtEng(lp.R, "Ω")} />
      <Label x={xC1 + 12} y={yT + 44} name="C₁" value={fmtEng(lp.C, "F")} anchor="start" />
      <Label x={xC2 + SER / 2} y={yT - 26} name="C₂" value={fmtEng(hp.C, "F")} />
      <Label x={xR2 + 12} y={yT + 44} name="R₂" value={fmtEng(hp.R, "Ω")} anchor="start" />
      <text x={(xA + xAo) / 2 - 4} y={yT - 26} textAnchor="middle" className="sch-label">ganho 1</text>

      <Terminal x={xIn} y={yT} label="+" side="l" />
      <Terminal x={xIn} y={yB} label="−" side="l" />
      <text x={12} y={(yT + yB) / 2 + 4} className="sch-label" textAnchor="middle">Vin</text>
      <Terminal x={xo} y={yT} label="+" side="r" />
      <Terminal x={xo} y={yB} label="−" side="r" />
      <text x={xo + 22} y={(yT + yB) / 2 + 4} className="sch-label" textAnchor="middle">Vout</text>

      <text x={(xR1 + xC1) / 2 + 10} y={yB + 24} textAnchor="middle" className="sch-stage">Passa-baixas</text>
      <text x={(xA + xAo) / 2} y={yB + 24} textAnchor="middle" className="sch-stage">Buffer</text>
      <text x={(xC2 + xR2) / 2 + 10} y={yB + 24} textAnchor="middle" className="sch-stage">Passa-altas</text>
    </svg>
  );
}
