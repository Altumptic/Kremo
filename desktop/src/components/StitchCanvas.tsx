// Cross-stitch drawn on canvas: the mascot that sews itself, and the band over
// the composer that keeps sewing while the agent works.
import React, { useEffect, useRef } from "react";
import { GHOST } from "../lib/ghost";
import { useSettings } from "../lib/settings";

const token = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim();

/** Sizes the backing store to the element and returns a CSS-pixel context. */
function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(canvas.clientWidth * ratio);
  const h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

/** Calls draw about 30 times a second while the canvas is on screen. */
function animate(canvas: HTMLCanvasElement, draw: (now: number) => void): () => void {
  let frame = 0;
  let last = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - last < 30 || canvas.clientWidth === 0) return;
    last = now;
    draw(now);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

const cross = (p: Path2D, x: number, y: number, r: number) => {
  p.moveTo(x - r, y - r);
  p.lineTo(x + r, y + r);
  p.moveTo(x + r, y - r);
  p.lineTo(x - r, y + r);
};

const COLS = GHOST[0].length;
const ROWS = GHOST.length;
const THREADS: Record<string, string> = {
  "1": "--ghost-1",
  "2": "--ghost-2",
  "3": "--ghost-3",
  e: "--ghost-eye",
  r: "--accent",
  k: "--ghost-eye",
};
const CELLS = GHOST.flatMap((row, y) =>
  [...row].flatMap((c, x) => (c === "." ? [] : [{ x, y, c: c === "h" ? "1" : c }])),
);
const EYE_ROWS = CELLS.filter((s) => s.c === "e").map((s) => s.y);
const EYE_TOP = Math.min(...EYE_ROWS);
const EYE_BOTTOM = Math.max(...EYE_ROWS);
const SEW_MS = 1500;

/**
 * The mascot, sewn row by row. Its eyes blink, or stay shut while asleep, and
 * its threads shy from the pointer.
 */
export const StitchGhost: React.FC<{ size?: number; asleep?: boolean }> = ({ size = 240, asleep = false }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { shown, calm } = useSettings();
  const started = useRef(0);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const colors = Object.fromEntries(
      Object.entries(THREADS).map(([c, name]) => [c, token(canvas, name)]),
    );
    const pointer = { x: -999, y: -999, pull: 0 };
    const move = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.x = e.clientX - box.left;
      pointer.y = e.clientY - box.top;
    };

    const draw = (now: number) => {
      const ctx = fit(canvas);
      if (!ctx) return;
      started.current ||= now;
      const age = calm ? Infinity : now - started.current;
      const cell = Math.min(canvas.clientWidth / COLS, canvas.clientHeight / ROWS);
      const left = (canvas.clientWidth - cell * COLS) / 2;
      const shut = asleep || (!calm && age > SEW_MS && now % 4600 < 130);
      const paths: Record<string, Path2D> = {};
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

      for (const s of CELLS) {
        // Sewing starts at the hem, each row running back from the last.
        const row = ROWS - 1 - s.y;
        const along = row % 2 ? COLS - 1 - s.x : s.x;
        const grown = Math.min(1, (age - ((row + along / COLS) / ROWS) * SEW_MS) / 160);
        if (grown <= 0) continue;
        let x = left + (s.x + 0.5) * cell;
        let y = (s.y + 0.5) * cell;
        if (!calm) {
          x += Math.sin(now / 1400 + s.y * 0.16) * (1 - s.y / ROWS) * 1.6;
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const near = Math.max(0, 1 - Math.hypot(dx, dy) / 46);
          if (near > 0) {
            const d = Math.hypot(dx, dy) || 1;
            x += (dx / d) * near * 9;
            y += (dy / d) * near * 9;
          }
        }
        let c = s.c;
        if (shut && c === "e" && Math.abs(s.y - (EYE_TOP + EYE_BOTTOM) / 2) > 0.6) c = "2";
        cross((paths[c] ??= new Path2D()), x, y, cell * 0.36 * grown);
      }
      ctx.lineCap = "round";
      for (const [c, path] of Object.entries(paths)) {
        // Eyes are sewn dense, so that they stay dark on light themes.
        ctx.lineWidth = Math.max(1.2, cell * (c === "e" ? 0.6 : 0.3));
        ctx.strokeStyle = colors[c];
        ctx.stroke(path);
      }
    };

    if (calm) {
      draw(0);
      const again = new ResizeObserver(() => draw(0));
      again.observe(canvas);
      return () => again.disconnect();
    }
    window.addEventListener("pointermove", move);
    const stop = animate(canvas, draw);
    return () => {
      stop();
      window.removeEventListener("pointermove", move);
    };
  }, [shown, calm, asleep]);

  return (
    <canvas
      ref={ref}
      className="stitch-ghost"
      style={{ width: (size * COLS) / ROWS + 24, height: size }}
      aria-hidden="true"
    />
  );
};

// One repeat of the band, bottom row last.
const BAND = [
  "....r.......",
  "...rwr......",
  "..rw.wr...w.",
  ".rw.r.wr.wrw",
  "..rw.wr...w.",
  "...rwr......",
  "....r.......",
];
const CELL = 5;
const BAND_ROWS = BAND.length;

interface Speck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  red: boolean;
}

/**
 * The embroidered hem over the composer. It rests half lit; while the agent
 * runs a needle sews it again and again, and typing shakes stitches loose.
 */
export const StitchBand: React.FC<{ running: boolean; strokes: number }> = ({ running, strokes }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { shown, calm } = useSettings();
  const specks = useRef<Speck[]>([]);
  const live = useRef({ running, energy: 0 });
  live.current.running = running;

  useEffect(() => {
    const width = ref.current?.clientWidth ?? 0;
    if (!strokes || calm || !width) return;
    for (let i = 0; i < 2; i++) {
      specks.current.push({
        x: width * (0.12 + Math.random() * 0.76),
        y: 0,
        vx: (Math.random() - 0.5) * 16,
        vy: -(26 + Math.random() * 30),
        born: performance.now(),
        life: 900 + Math.random() * 700,
        red: Math.random() < 0.6,
      });
    }
    specks.current = specks.current.slice(-60);
  }, [strokes, calm]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const accent = token(canvas, "--accent");
    const thread = token(canvas, "--ghost-1");
    let previous = 0;

    const draw = (now: number) => {
      const ctx = fit(canvas);
      if (!ctx) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dt = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      const state = live.current;
      state.energy += ((state.running ? 1 : 0) - state.energy) * (calm ? 1 : Math.min(1, dt * 4));

      const cols = Math.floor(w / CELL);
      const offset = (w - cols * CELL) / 2;
      const top = h - BAND_ROWS * CELL - 2;
      const needle = ((now / 2600) % 1.15) * cols;
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = "round";
      ctx.lineWidth = 1.5;

      for (let x = 0; x < cols; x++) {
        // Center the repeat so that both ends match.
        const at = (((x - Math.floor(cols / 2) + 4) % 12) + 12) % 12;
        const edge = Math.min(1, Math.min(x, cols - 1 - x) / (cols * 0.22));
        const idle = 0.42 + (calm ? 0 : 0.1 * Math.sin(now / 900 - x * 0.14));
        const behind = needle - x;
        const sewn = behind < 0 ? 0.13 : Math.max(0.42, 1 - behind / (cols * 0.55));
        const alpha = edge * (idle + (sewn - idle) * (calm ? 0 : state.energy));
        for (const [color, code] of [[accent, "r"], [thread, "w"]]) {
          const path = new Path2D();
          for (let y = 0; y < BAND_ROWS; y++) {
            if (BAND[y][at] !== code) continue;
            const pop = state.energy * Math.max(0, 1 - Math.abs(behind) / 3);
            cross(path, offset + (x + 0.5) * CELL, top + (y + 0.5) * CELL - pop * 2, 1.7 + pop * 0.7);
          }
          ctx.globalAlpha = code === "w" ? alpha * 0.75 : alpha;
          ctx.strokeStyle = color;
          ctx.stroke(path);
        }
      }

      if (!calm) {
        // Lint in the air: a little at rest, a trail behind the needle.
        if (Math.random() < dt * (0.9 + state.energy * 14)) {
          const x = state.energy > 0.5 ? offset + Math.min(needle, cols) * CELL : w * Math.random();
          specks.current.push({
            x,
            y: 0,
            vx: (Math.random() - 0.5) * 14,
            vy: -(8 + Math.random() * 16),
            born: now,
            life: 2200 + Math.random() * 1800,
            red: Math.random() < 0.5,
          });
        }
        specks.current = specks.current.filter((s) => now - s.born < s.life);
        for (const s of specks.current) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.vy *= 1 - 0.35 * dt;
          const t = (now - s.born) / s.life;
          const edge = Math.min(1, Math.min(s.x, w - s.x) / (w * 0.12));
          const path = new Path2D();
          cross(path, s.x, top + s.y, 1.6);
          ctx.globalAlpha = Math.max(0, edge * Math.sin(Math.PI * Math.min(1, t)) * 0.8);
          ctx.strokeStyle = s.red ? accent : thread;
          ctx.stroke(path);
        }
      }
      ctx.globalAlpha = 1;
    };

    if (calm) {
      draw(0);
      const again = new ResizeObserver(() => draw(0));
      again.observe(canvas);
      return () => again.disconnect();
    }
    return animate(canvas, draw);
  }, [shown, calm]);

  return <canvas ref={ref} className="stitch-band" aria-hidden="true" />;
};
