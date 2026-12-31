// Altumptic cross-stitch ornament. Every stitch carries its order in --i, so
// CSS can sew the pattern one stitch at a time.
import React from "react";
import { patternOf } from "../lib/mcp";

type Color = "red" | "white";

interface Stitch {
  x: number;
  y: number;
  color: Color;
}

const CELL = 6;

const StitchPath: React.FC<{ s: Stitch; order: number }> = ({ s, order }) => (
  <path
    className={`stitch stitch-${s.color}`}
    style={{ "--i": order } as React.CSSProperties}
    d={`M${s.x * CELL + 1} ${s.y * CELL + 1}l${CELL - 2} ${CELL - 2}m0 ${2 - CELL}l${2 - CELL} ${CELL - 2}`}
  />
);

const Stitches: React.FC<{ stitches: Stitch[]; cols: number; rows: number; className?: string }> = ({
  stitches,
  cols,
  rows,
  className,
}) => (
  <svg
    className={`stitches ${className ?? ""}`}
    viewBox={`0 0 ${cols * CELL} ${rows * CELL}`}
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    {stitches.map((s) => (
      <StitchPath key={`${s.x}.${s.y}`} s={s} order={s.x} />
    ))}
  </svg>
);

function fromRows(rows: string[], offset = 0): Stitch[] {
  return rows.flatMap((row, y) =>
    [...row].flatMap((c, x): Stitch[] =>
      c === "." ? [] : [{ x: x + offset, y, color: c === "r" ? "red" : "white" }],
    ),
  );
}

const MOTIF = ["..r..", ".rwr.", "rw.wr", ".rwr.", "..r.."];

export const StitchMark: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 30 30" className="stitches" aria-hidden="true">
    {fromRows(MOTIF).map((s) => (
      <StitchPath key={`${s.x}.${s.y}`} s={s} order={s.x + s.y} />
    ))}
  </svg>
);

/** Running indicator: stitches sewn over and over. */
export const StitchLoader: React.FC<{ label: string }> = ({ label }) => (
  <span className="stitch-loader" role="status">
    <svg width="42" height="6" viewBox="0 0 42 6" className="stitches" aria-hidden="true">
      {Array.from({ length: 7 }, (_, x) => (
        <StitchPath key={x} order={x} s={{ x, y: 0, color: x % 2 ? "white" : "red" }} />
      ))}
    </svg>
    <span>{label}</span>
  </span>
);

/** An embroidered sign of its own for every name. */
export const StitchSign: React.FC<{ name: string; size?: number }> = ({ name, size = 36 }) => {
  const rows = patternOf(name);
  const side = rows.length * CELL;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${side} ${side}`} className="stitches stitch-sign" aria-hidden="true">
      {fromRows(rows).map((s) => (
        <StitchPath key={`${s.x}.${s.y}`} s={s} order={0} />
      ))}
    </svg>
  );
};
