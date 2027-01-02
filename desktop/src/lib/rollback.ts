// Opens the question about rolling back, from the command palette.
const EVENT = "iskro-rollback";

export const askRollback = () => window.dispatchEvent(new Event(EVENT));

export function onRollback(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
