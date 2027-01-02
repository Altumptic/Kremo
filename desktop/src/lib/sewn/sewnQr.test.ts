import { createHash } from "node:crypto";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { frame } from "./frame";
import { BLACK_CLOTH, WHITE_CLOTH, type Rows, type Threads } from "./needle";
import { encode, MOTIFS, sewQr } from "./sewnQr";

/** Reads a stitched picture back with a reader that is not ours. */
function read(rows: Rows, threads: Threads): string | undefined {
  const cell = 3;
  const [w, h] = [rows[0].length * cell, rows.length * cell];
  const data = new Uint8ClampedArray(w * h * 4);
  const rgb = [threads.cloth, threads.one, threads.two].map((c) =>
    [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)),
  );
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const thread = rows[Math.floor(y / cell)][Math.floor(x / cell)];
      data.set([...rgb[thread], 255], (y * w + x) * 4);
    }
  }
  return jsQR(data, w, h, { inversionAttempts: "attemptBoth" })?.data;
}

const provider = JSON.stringify({
  iskro_provider: { id: "ollama", type: "openai-compat", base_url: "http://localhost:11434/v1" },
});

describe("sewn QR", () => {
  for (const text of ["https://altumptic.com", provider, "Привіт із Києва"]) {
    for (const id of MOTIFS) {
      it(`reads back: ${id}, ${text.slice(0, 22)}`, () => {
        const hash = new Uint8Array(createHash("sha256").update(text).digest());
        for (const night of [true, false]) {
          const { rows } = sewQr(encode(text), hash, id, night);
          expect(read(frame(rows, []), night ? BLACK_CLOTH : WHITE_CLOTH)).toBe(text);
        }
      });
    }
  }
});
