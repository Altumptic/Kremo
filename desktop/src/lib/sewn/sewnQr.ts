import QRCode from "qrcode";
import type { Thread } from "./needle";
import { SQUARE, weave } from "./weave";

/**
 * A QR code sewn as a vyshyvanka. A module is three stitches by three. On bare
 * cloth a dark one is a small black cross; on the ornament a light one is a
 * small bare cross. So the middle of every module, and its average shade, still
 * say dark or light, while a person sees the ornament. The marks a reader looks
 * for first, the corners and the dotted lines, are sewn solid.
 */
export const MODULE = 3;
/** Bare cloth round the code, in stitches: the four modules the standard asks for. */
export const EDGE = 4 * MODULE;

export const MOTIFS = ["mountains", "star", "rhomb", "own"] as const;
export type Motif = (typeof MOTIFS)[number];

type Paint = (x: number, y: number) => Thread;

/**
 * Three summits over the surface, firs before them, and stripes of light under
 * it. On black cloth the snow is white and a red sun stands behind; on white
 * cloth the mountain itself is red, and its snow is bare cloth.
 */
function mountains(half: number, _hash: Uint8Array, night: boolean): Paint {
  const at = (share: number) => Math.round(share * half);
  const summits = [
    [0, at(night ? -0.4 : -0.6), 0.86],
    [at(-0.7), at(-0.02), 0.82],
    [at(0.72), at(-0.08), 0.82],
  ] as const;
  const ground = at(0.46);
  const [sunAt, sunR] = [at(-0.58), at(0.37)];
  const firs = [
    [at(-0.5), at(0.36)], [at(-0.3), at(0.24)], [at(0.34), at(0.3)], [at(0.56), at(0.4)],
  ] as const;
  return (x, y) => {
    if (y >= ground) {
      const deep = y - ground;
      return deep >= 2 && Math.abs(x) < sunR * (1.1 - deep / (half * 0.62)) && (deep - 2) % 7 < 4 ? 2 : 0;
    }
    for (const [cx, tall] of firs) {
      const down = y - (ground - tall);
      if (down >= 0 && Math.abs(x - cx) <= Math.floor(down * 0.16) + (down % 6) * 0.7) return 0;
    }
    for (const [cx, cy, slope] of summits) {
      const down = y - cy;
      const across = x - cx;
      if (down < 0 || Math.abs(across) > down / slope) continue;
      const shade = across > 2 && down > 6 && (across * 2 + down) % 22 < 7;
      if (night) return shade ? 0 : 1;
      // Between the snow and the rock runs a line of teeth.
      const teeth = down - half * 0.24 - Math.abs((((across + 60) % 12) + 12) % 12 - 6);
      return shade || (teeth > 0 && teeth < 4) ? 0 : 2;
    }
    const down = y - sunAt;
    return night && x * x + down * down <= sunR * sunR && (down < -sunR * 0.4 || (down + sunR) % 7 >= 2) ? 2 : 0;
  };
}

/** The eight-pointed star, ruzha: eight petals, each parted along its middle, and a rhomb between the points. */
function star(half: number): Paint {
  const petal = Math.floor(half / 2) - 1;
  return (x, y) => {
    const [far, near] = [Math.max(Math.abs(x), Math.abs(y)), Math.min(Math.abs(x), Math.abs(y))];
    const lean = far - near;
    if (near >= 2 && lean >= 2 && near <= petal && lean <= petal) return Math.abs(near - lean) <= 1 ? 0 : 2;
    return Math.abs(far - (half - 7)) + near <= 6 ? 2 : 0;
  };
}

/** Rhombs inside rhombs. */
function rhomb(half: number): Paint {
  return (x, y) => {
    const d = Math.abs(x) + Math.abs(y);
    return d <= half && (d <= 6 || (half - d) % 11 < 5) ? 2 : 0;
  };
}

/** The pattern of the text itself, as large as whole stitches allow. */
function own(half: number, hash: Uint8Array): Paint {
  const square = weave(hash);
  const scale = Math.floor((half * 2 + 1) / SQUARE);
  const from = Math.floor((SQUARE * scale) / 2);
  return (x, y) => (square[Math.floor((y + from) / scale)]?.[Math.floor((x + from) / scale)] ? 2 : 0);
}

const PAINT: Record<Motif, (half: number, hash: Uint8Array, night: boolean) => Paint> = { mountains, star, rhomb, own };

export type Sewn = { side: number; modules: number; rows: Thread[][] };

type Code = { size: number; dark: boolean[][]; fixed: boolean[][] };

/** Up to this version a code takes the strongest level even if it grows. */
const STRONGEST_TO = 8;
const MEDIUM_FROM = 16;
/** A landscape needs more stitches than the smallest codes have. */
const SMALLEST = 5;

/** The modules of a code, as resistant to damage as its length allows. */
export function encode(text: string): Code {
  let made = QRCode.create(text, { errorCorrectionLevel: "H" });
  if (made.version > STRONGEST_TO) made = QRCode.create(text, { errorCorrectionLevel: "Q" });
  if (made.version >= MEDIUM_FROM) made = QRCode.create(text, { errorCorrectionLevel: "M" });
  if (made.version < SMALLEST) made = QRCode.create(text, { errorCorrectionLevel: "H", version: SMALLEST });
  const { size, data, reservedBit } = made.modules;
  const grid = (bits: Uint8Array) =>
    Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => Boolean(bits[y * size + x])));
  return { size, dark: grid(data), fixed: grid(reservedBit) };
}

/**
 * Every stitch of the cloth, edge included. `hash` is the SHA-256 of the text.
 * On white cloth thread 1 is black. On black cloth (`night`) it is white, and
 * the whole code is light on dark: red is then the ground, not the code.
 */
export function sewQr(code: Code, hash: Uint8Array, motif: Motif, night: boolean): Sewn {
  const inside = code.size * MODULE;
  const half = (inside - 1) / 2;
  const side = inside + EDGE * 2;
  const paint = PAINT[motif](half, hash, night);
  // The heart of each corner mark is red on white cloth, as the core of our mark is.
  const heart = (at: number) => at >= 2 && at <= 4;
  const far = (at: number) => heart(code.size - 1 - at);
  const rows = Array.from({ length: side }, (_, row) =>
    Array.from({ length: side }, (_, column): Thread => {
      const [x, y] = [column - EDGE, row - EDGE];
      if (x < 0 || y < 0 || x >= inside || y >= inside) return 0;
      const [mx, my] = [Math.floor(x / MODULE), Math.floor(y / MODULE)];
      const dark = code.dark[my][mx];
      if (code.fixed[my][mx]) return !dark ? 0 : !night && ((heart(mx) && (heart(my) || far(my))) || (far(mx) && heart(my))) ? 2 : 1;
      const thread = paint(x - half, y - half);
      const cross = x % MODULE === 1 || y % MODULE === 1;
      if (night && thread === 2) return dark && cross ? 1 : 2;
      return dark ? thread || (cross ? 1 : 0) : cross ? 0 : thread;
    }),
  );
  return { side, modules: code.size, rows };
}
