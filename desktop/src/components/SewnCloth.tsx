import React, { useEffect, useRef } from "react";
import { useSettings } from "../lib/settings";
import { sewRows, type Rows, type Threads } from "../lib/sewn/needle";
import { EDGE } from "../lib/sewn/sewnQr";

const SEW_MS = 700;

/** A stitched picture. A new ornament is sewn from the middle outwards; new text shows at once. */
export const SewnCloth: React.FC<{ rows: Rows; threads: Threads; turn: string; label: string }> = ({
  rows,
  threads,
  turn,
  label,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const sewing = useRef({ turn: "", start: 0 });
  const { calm } = useSettings();
  const [wide, tall] = [rows[0].length, rows.length];

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    // New text during the sewing joins it where it is.
    if (sewing.current.turn !== turn) sewing.current = { turn, start: performance.now() };
    let frame = 0;
    const draw = (share: number) => {
      const reach = share * Math.max(wide, tall) * 0.72;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sewRows(
        ctx,
        rows,
        canvas.width / wide,
        0,
        0,
        threads,
        share >= 1
          ? undefined
          : (x, y) => Math.max(Math.abs(x - wide / 2), Math.abs(y - tall / 2)) < reach,
      );
    };
    // Whole pixels for a stitch, so that no seam shows between two of them.
    const cell = () =>
      Math.max(2, Math.ceil((canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2)) / wide));
    const measure = () => {
      canvas.width = wide * cell();
      canvas.height = tall * cell();
    };
    const tick = () => {
      const share = calm ? 1 : Math.min(1, (performance.now() - sewing.current.start) / SEW_MS);
      draw(share);
      if (share < 1) frame = requestAnimationFrame(tick);
    };
    const size = new ResizeObserver(() => {
      if (wide * cell() === canvas.width) return;
      measure();
      draw(1);
    });
    measure();
    tick();
    size.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
    };
  }, [rows, threads, turn, wide, tall, calm]);

  return (
    <div className="cloth" style={{ background: threads.cloth }}>
      <canvas ref={ref} width={wide} height={tall} role="img" aria-label={label} />
    </div>
  );
};

/** The code alone, one pixel a stitch. */
export const SewnMini: React.FC<{ rows: Rows; threads: Threads }> = ({ rows, threads }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    // The bare edge is left out: the button has one of its own.
    canvas.width = canvas.height = rows.length - EDGE * 2;
    rows.forEach((row, y) =>
      row.forEach((thread, x) => {
        if (!thread) return;
        ctx.fillStyle = thread === 1 ? threads.one : threads.two;
        ctx.fillRect(x - EDGE, y - EDGE, 1, 1);
      }),
    );
  }, [rows, threads]);
  return <canvas ref={ref} style={{ background: threads.cloth }} aria-hidden="true" />;
};
