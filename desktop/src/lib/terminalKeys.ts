// Turns key presses into what the core's terminal takes.
type Press = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"> & {
  altGraph: boolean;
};

const NAMED: Record<string, string> = {
  Enter: "enter",
  Tab: "tab",
  Backspace: "backspace",
  Escape: "esc",
  Delete: "delete",
  Insert: "insert",
  Home: "home",
  End: "end",
  PageUp: "pgup",
  PageDown: "pgdown",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

export type TerminalKey = { text: string } | { key: string };

/** Null for what is not for the terminal: bare modifiers, dead keys. */
export function terminalKey(e: Press): TerminalKey | null {
  if (e.metaKey) return null;
  const mods = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift"].filter(Boolean);
  const named = NAMED[e.key] ?? (/^F([1-9]|1[0-2])$/.test(e.key) ? e.key.toLowerCase() : "");
  if (named) return { key: [...mods, named].join("+") };
  if ([...e.key].length !== 1) return null;
  if (e.altGraph || (!e.ctrlKey && !e.altKey)) return { text: e.key };
  // By position, so that Ctrl+C works on a Cyrillic layout.
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? /^Digit(\d)$/.exec(e.code)?.[1];
  const char = letter ?? e.key;
  if (char === "+") return null;
  return { key: [...mods.filter((m) => m !== "shift"), char].join("+") };
}
