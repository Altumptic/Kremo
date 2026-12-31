import type { Rows, Thread } from "./needle";

/** Bare cloth outside the frame, the width of the chains at the sides, and the rows of the lower band. */
const [OUT, CHAIN, BAND] = [6, 17, 29];

/** The eight-pointed star round 0,0. */
function ruzha(x: number, y: number, r: number): Thread {
  const [far, near] = [Math.max(Math.abs(x), Math.abs(y)), Math.min(Math.abs(x), Math.abs(y))];
  const half = Math.floor(r / 2);
  if (far === 0) return 1;
  if (far > r || near > half || far - near > half || near === 0 || far === near) return 0;
  return near === half || far - near === half ? 1 : 2;
}

/** A chain of rhombs down each side, with a red heart in every one and a stitch between them. */
function chain(x: number, y: number): Thread {
  const down = (((y + 10) % 20) + 20) % 20 - 10;
  const d = Math.abs(x) + Math.abs(down);
  if (d === 8 || d === 7) return 1;
  if (d <= 4) return d <= 1 ? 1 : 2;
  const e = Math.abs(x) + Math.abs(Math.abs(down) - 10);
  if (e <= 1) return 2;
  return Math.abs(Math.abs(x) - 7) + Math.abs(Math.abs(down) - 10) <= 1 ? 2 : 0;
}

/** The hem: a mountain in every second rhomb, a star in the others. */
function hem(x: number, y: number): Thread {
  const n = Math.round(x / 28);
  const u = x - n * 28;
  const d = Math.abs(u) + Math.abs(y);
  if (n % 2 === 0) {
    if (d === 14) return 1;
    if (d === 11) return 2;
    if (d > 9) return 0;
    const slope = y + 5 - Math.abs(u);
    return slope < 0 || y > 4 ? 0 : slope < 4 ? 1 : (Math.abs(u) + y) % 3 === 0 ? 2 : 0;
  }
  if (d === 14) return 2;
  return ruzha(u, y, 8);
}

/** A thread across, a small star in its middle. */
function thread(x: number, y: number, half: number): Thread {
  const star = ruzha(x, y, 7);
  if (star) return star;
  const a = Math.abs(x);
  if (a + Math.abs(y) <= 9) return 0;
  if (a > half) return 0;
  if (Math.abs(a - 14) + Math.abs(y) <= 1) return 2;
  return y === 0 && a > 17 ? 1 : 0;
}

/**
 * Lays a frame round a code as on a towel, a rushnyk: chains at the sides, a
 * thread above and below, a hem of mountains and stars, and the caption last.
 * The bare edge the code brings with it stays bare, so a reader still finds it.
 */
export function frame(code: Rows, caption: Rows): Rows {
  const side = code.length;
  const wide = side + 2 * (OUT + CHAIN);
  const mid = (wide - 1) / 2;
  const [top, codeAt] = [OUT + 7, OUT + 14];
  const low = codeAt + side + 7;
  const hemAt = low + 13 + (BAND - 1) / 2;
  const captionAt = hemAt + (BAND - 1) / 2 + 9;
  const tall = caption.length ? captionAt + caption.length + OUT + 4 : hemAt + (BAND - 1) / 2 + OUT + 1;
  const left = caption.length ? Math.floor((wide - caption[0].length) / 2) : 0;
  // Only whole figures: the hem ends where the next one would be cut.
  const reach = Math.floor((mid - OUT - 14) / 28) * 28 + 14;
  const chains = Math.floor((side / 2 - 2) / 20) * 20 + 10;
  return Array.from({ length: tall }, (_, y) =>
    Array.from({ length: wide }, (_, x): Thread => {
      const across = x - mid;
      const [inX, inY] = [x - OUT - CHAIN, y - codeAt];
      if (inX >= 0 && inX < side && inY >= 0 && inY < side) return code[inY][inX];
      if (inX < 0 || inX >= side) {
        const down = Math.round(y - codeAt - (side - 1) / 2);
        const from = Math.abs(across) - (mid - OUT - (CHAIN - 1) / 2);
        if (Math.abs(down) <= chains && Math.abs(from) <= (CHAIN - 1) / 2) return chain(from, down);
      }
      if (Math.abs(y - top) <= 7) return thread(across, y - top, side / 2 - 4);
      if (Math.abs(y - low) <= 7) return thread(across, y - low, side / 2 - 4);
      if (Math.abs(y - hemAt) <= (BAND - 1) / 2) return Math.abs(across) <= reach ? hem(across, y - hemAt) : 0;
      return caption[y - captionAt]?.[x - left] ?? 0;
    }),
  );
}
