/** 0 is bare cloth, 1 the first thread, 2 the second. */
export type Thread = 0 | 1 | 2;

/** What a stitched picture is made of: rows of threads, 0 for bare cloth. */
export type Rows = readonly (readonly Thread[])[];
export type Threads = { cloth: string; one: string; two: string };

/** The three colours of the brand, on white cloth. A reader of QR codes expects dark on light. */
export const WHITE_CLOTH: Threads = { cloth: "#f4f0ea", one: "#0d0e0f", two: "#c81e2b" };
export const BLACK_CLOTH: Threads = { cloth: "#0d0e0f", one: "#f4f0ea", two: "#c81e2b" };

/**
 * A cross as an outline, for a stitch one unit wide: full at the corners, with
 * a notch in every side. `end` is how much of a side each of its two ends
 * takes. On the screen the cross may show; in a file the stitches are denser,
 * because a reader that opens the file sees it sharper than any camera does.
 */
const cross = (end: number): [number, number][] => [[0, 0], [end, 0], [0.5, 0.5 - end], [1 - end, 0], [1, 0], [1, end], [0.5 + end, 0.5], [1, 1 - end], [1, 1], [1 - end, 1], [0.5, 0.5 + end], [end, 1], [0, 1], [0, 1 - end], [0.5 - end, 0.5], [0, end]];
const ON_SCREEN = cross(0.34);
const IN_A_FILE = cross(0.42);

/**
 * Sews rows on a canvas. A path holds one thread of one row: filling a cross
 * at a time is slow, and so is one path with ten thousand of them.
 */
export function sewRows(ctx: CanvasRenderingContext2D, rows: Rows, cell: number, left: number, top: number, threads: Threads, shown?: (x: number, y: number) => boolean, outline = ON_SCREEN) {
  for (const thread of [1, 2] as const) {
    ctx.fillStyle = thread === 1 ? threads.one : threads.two;
    rows.forEach((row, y) => {
      ctx.beginPath();
      row.forEach((value, x) => {
        if (value !== thread || (shown && !shown(x, y))) return;
        outline.forEach(([a, b], i) => (i ? ctx.lineTo(left + (x + a) * cell, top + (y + b) * cell) : ctx.moveTo(left + (x + a) * cell, top + (y + b) * cell)));
        ctx.closePath();
      });
      ctx.fill();
    });
  }
}

const FACE = '"Altum", "Onest Variable", sans-serif';

/** Loads the letters a caption needs before it is counted into stitches. */
export const readyLetters = (text: string) => document.fonts.load(`600 24px ${FACE}`, text).catch(() => []);

/** Smaller letters than this fall apart into loose stitches. */
const FLOOR = 13;

/** Words laid into lines that fit; a word too long for a line of its own is broken. No sign is dropped. */
export function wrap(text: string, fits: (line: string) => boolean): string[] {
  const lines = [""];
  for (const word of text.trim().split(/\s+/)) {
    const last = lines[lines.length - 1];
    const joined = last ? `${last} ${word}` : word;
    if (fits(joined)) {
      lines[lines.length - 1] = joined;
      continue;
    }
    if (last) lines.push("");
    for (const sign of word) {
      if (lines[lines.length - 1] && !fits(lines[lines.length - 1] + sign)) lines.push("");
      lines[lines.length - 1] += sign;
    }
  }
  return lines;
}

/**
 * Text in counted stitches: the letters of our typeface, drawn small and kept
 * where a stitch would be more than half covered. The size steps down until the
 * words fit one line; below the smallest legible size they take more lines.
 */
export function letters(text: string, widest: number, tall = 20, thread: Thread = 1): Thread[][] {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ctx || !text.trim()) return [];
  let size = tall;
  const face = () => `600 ${size}px ${FACE}`;
  const fits = (line: string) => ctx.measureText(line).width + 2 <= widest;
  ctx.font = face();
  while (size > FLOOR && !fits(text.trim())) {
    size--;
    ctx.font = face();
  }
  const lines = wrap(text, fits);
  const step = Math.ceil(size * 1.3);
  const width = Math.min(widest, Math.ceil(Math.max(...lines.map((line) => ctx.measureText(line).width))) + 2);
  const height = step * lines.length + Math.ceil(size * 0.4);
  ctx.canvas.width = width;
  ctx.canvas.height = height;
  ctx.font = face();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";
  lines.forEach((line, i) => ctx.fillText(line, width / 2, Math.round(size * 1.05) + i * step));
  const { data } = ctx.getImageData(0, 0, width, height);
  const rows = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x): Thread => (data[(y * width + x) * 4 + 3] > 120 ? thread : 0)));
  // Bare rows above and below the letters are the page's business, not theirs.
  while (rows.length && rows[0].every((value) => !value)) rows.shift();
  while (rows.length && rows[rows.length - 1].every((value) => !value)) rows.pop();
  return rows;
}

/** One picture over another, both centred, with bare rows between and under them. */
export function stack(over: Rows, under: Rows, between: number, after: number): Rows {
  if (!under.length) return over;
  const wide = over[0].length;
  const bare = () => Array<Thread>(wide).fill(0);
  const left = Math.floor((wide - under[0].length) / 2);
  return [
    ...over,
    ...Array.from({ length: between }, bare),
    ...under.map((row) => bare().map((_, x): Thread => row[x - left] ?? 0)),
    ...Array.from({ length: after }, bare),
  ];
}

/** Lines of sewn words one under another, each in the middle of the cloth. */
export function lines(parts: Rows[], wide: number, between = 5): Rows {
  const centred = (rows: Rows): Rows => rows.map((row) => Array.from({ length: wide }, (_, x): Thread => row[x - Math.floor((wide - row.length) / 2)] ?? 0));
  const sewn = parts.filter((rows) => rows.length && rows[0].length <= wide);
  return sewn.length > 1 ? sewn.slice(1).reduce((over, rows) => stack(over, rows, between, 0), centred(sewn[0])) : (sewn[0] ?? []);
}

export function rowsToPng(rows: Rows, threads: Threads, cell = 12): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = rows[0].length * cell;
  canvas.height = rows.length * cell;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = threads.cloth;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  sewRows(ctx, rows, cell, 0, 0, threads, undefined, IN_A_FILE);
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}
