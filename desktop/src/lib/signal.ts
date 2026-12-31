// Tells the person that the agent finished or needs them, while they are in
// another window.
import { requestAttention } from "./bridge";
import { settings } from "./settings";

/** Two soft notes, made on the spot. */
export function chime() {
  const audio = new AudioContext();
  [587.33, 880].forEach((pitch, i) => {
    const at = audio.currentTime + i * 0.13;
    const tone = audio.createOscillator();
    const loud = audio.createGain();
    tone.type = "sine";
    tone.frequency.value = pitch;
    loud.gain.setValueAtTime(0, at);
    loud.gain.linearRampToValueAtTime(0.14, at + 0.02);
    loud.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    tone.connect(loud).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.5);
    if (i) tone.onended = () => void audio.close();
  });
}

export function signal() {
  if (document.hasFocus()) return;
  const { sound, flash } = settings();
  if (sound) chime();
  // Cosmetic: a shell that refuses must not turn into an error.
  if (flash) void requestAttention().catch(() => undefined);
}
