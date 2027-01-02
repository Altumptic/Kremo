// Tells the person that the agent finished or needs them.
import { requestAttention } from "./bridge";
import { settings } from "./settings";

/** What happened: the work is done, or the agent can't go on alone. */
export type Occasion = "done" | "needs";

/** Two soft notes that rise when it is done, three that ask when it is not. */
const TUNES: Record<Occasion, [pitch: number, after: number][]> = {
  done: [
    [587.33, 0],
    [880, 0.13],
  ],
  needs: [
    [783.99, 0],
    [783.99, 0.18],
    [1046.5, 0.36],
  ],
};

let audio: AudioContext | null = null;

/** Plays a tune, made on the spot. */
export async function chime(what: Occasion = "done") {
  audio ??= new AudioContext();
  const ctx = audio;
  // The browser puts it to sleep in a window that was hidden for long.
  if (ctx.state !== "running") await ctx.resume();
  // A device that just woke up swallows the first moment.
  const start = ctx.currentTime + 0.08;
  for (const [pitch, after] of TUNES[what]) {
    const at = start + after;
    const tone = ctx.createOscillator();
    const loud = ctx.createGain();
    tone.type = "sine";
    tone.frequency.value = pitch;
    loud.gain.setValueAtTime(0.0001, at);
    loud.gain.linearRampToValueAtTime(0.22, at + 0.02);
    loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
    tone.connect(loud).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.62);
  }
}

/** Cosmetic: what the system refuses must not turn into an error. */
export function signal(what: Occasion) {
  const here = document.hasFocus();
  const { soundWhen, flash } = settings();
  if (soundWhen === "always" || (soundWhen === "away" && !here)) void chime(what).catch(() => undefined);
  if (flash && !here) void requestAttention().catch(() => undefined);
}
