// When the person last did anything in either window. The time is shared
// through localStorage, so that typing in the widget keeps the app unlocked.
const KEY = "iskro.active";
const STEP = 5000;

let last = 0;

function touch() {
  const now = Date.now();
  if (now - last < STEP) return;
  last = now;
  try {
    localStorage.setItem(KEY, String(now));
  } catch {
    // Without a store each window counts on its own.
  }
}

export function watchActivity() {
  touch();
  for (const name of ["pointermove", "pointerdown", "keydown", "wheel"]) {
    window.addEventListener(name, touch, { passive: true, capture: true });
  }
}

/** Milliseconds since the last input in either window. */
export function idleFor(): number {
  let shared = 0;
  try {
    shared = Number(localStorage.getItem(KEY)) || 0;
  } catch {
    // See touch.
  }
  return Date.now() - Math.max(last, shared);
}
