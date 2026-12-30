// Altumptic cross-stitch ornament. Every stitch carries its order in --i, so
// CSS can sew the pattern one stitch at a time.
import React from "react";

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

export const StitchDivider: React.FC<{ repeat?: number }> = ({ repeat = 8 }) => {
  const stitches = Array.from({ length: repeat }, (_, i) => [
    ...fromRows(MOTIF, i * 7),
    { x: i * 7 + 5, y: 2, color: "white" as const },
  ]).flat();
  return <Stitches className="stitch-divider" stitches={stitches} cols={repeat * 7} rows={5} />;
};

const COLS = 72;
const HORIZON = 13;

/** Ridge height in stitches per column: three peaks over the horizon. */
function ridge(x: number): number {
  const peaks: [number, number][] = [
    [12, 7],
    [28, 11],
    [46, 8],
    [64, 4],
  ];
  return Math.max(0, ...peaks.map(([c, h]) => Math.round(h - Math.abs(x - c) * 0.72)));
}

function landscape(): Stitch[] {
  const cells = new Map<string, Stitch>();
  const put = (x: number, y: number, color: Color) => cells.set(`${x}.${y}`, { x, y, color });

  // Striped red sun behind the ridge.
  const [sx, sy, r] = [57, 6, 5.2];
  for (let y = 0; y < HORIZON; y += 2) {
    for (let x = sx - 6; x <= sx + 6; x++) {
      if ((x - sx) ** 2 + (y - sy) ** 2 <= r * r) put(x, y, "red");
    }
  }
  for (let x = 0; x < COLS; x++) {
    const h = ridge(x);
    if (h > 0) {
      put(x, HORIZON - h, "white");
      if (h > 7) put(x, HORIZON - h + 1, "white");
      // Sun is hidden where the mountain stands in front of it.
      for (let y = HORIZON - h + 2; y < HORIZON; y++) cells.delete(`${x}.${y}`);
    }
    put(x, HORIZON, "white");
    // Below the horizon the ridge is mirrored into geometric ornament.
    for (let d = 1; d <= h; d++) {
      const red = (x + d) % 4 === 0 || (x - d + 64) % 4 === 0;
      if (d === h) put(x, HORIZON + d, "red");
      else if (red) put(x, HORIZON + d, "red");
    }
    if (h === 0 && x % 6 === 3) put(x, HORIZON + 2, "red");
  }
  return [...cells.values()];
}

const LANDSCAPE = landscape();

export const StitchLandscape: React.FC = () => (
  <Stitches className="stitch-landscape" stitches={LANDSCAPE} cols={COLS} rows={HORIZON + 12} />
);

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
