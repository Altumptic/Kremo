// Puts a file's path into the message being written, from another part of
// the window.
const EVENT = "kremo-mention";

export const mention = (path: string) =>
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: path }));

export function onMention(fn: (path: string) => void): () => void {
  const listener = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
