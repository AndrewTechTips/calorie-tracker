// The Pantry's tile: three concentric arcs, one per macro, each sweeping its
// share of the calories (UPGRADE_PLAN.md Phase 3.5a). The geometry is
// js/macroMark.js's, shared with the journal's string version.
import { MACRO_MARK_GEOMETRY, macroMarkArcs } from "../../js/macroMark.js";

const { viewBox, centre, stroke } = MACRO_MARK_GEOMETRY as { viewBox: number; centre: number; stroke: number };

type Arc = { r: number; circumference: number; length: number | null; colorVar: string };

export function MacroMark({ macros, size = 40 }: { macros: { protein?: number; carbs?: number; fats?: number }; size?: number }) {
  const arcs = macroMarkArcs(macros) as Arc[];
  return (
    <svg viewBox={`0 0 ${viewBox} ${viewBox}`} width={size} height={size} aria-hidden="true" focusable="false">
      {arcs.map(({ r, circumference, length, colorVar }) => (
        <g key={r}>
          <circle cx={centre} cy={centre} r={r} fill="none" stroke="currentColor" strokeOpacity="0.13" strokeWidth={stroke} />
          {length === null ? null : (
            <circle
              cx={centre}
              cy={centre}
              r={r}
              fill="none"
              stroke={`var(${colorVar})`}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${length.toFixed(2)} ${(circumference - length).toFixed(2)}`}
              transform={`rotate(-90 ${centre} ${centre})`}
            />
          )}
        </g>
      ))}
    </svg>
  );
}
