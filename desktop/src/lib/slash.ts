// Commands typed after a slash at the start of a message.
import type { CommandArgument } from "./types";

/** What was typed after the slash, or null when the text is not a command. */
export const slashAt = (text: string): string | null => /^\/(\S*)$/.exec(text)?.[1].toLowerCase() ?? null;

/** The shell command of a message that starts with an exclamation mark. */
export const shellOf = (text: string): string => (text.startsWith("!") ? text.slice(1).trim() : "");

/** Puts the values in place of $NAME. */
export function fillArguments(content: string, args: CommandArgument[], values: Record<string, string>): string {
  const known = new Set(args.map((a) => a.id));
  return content.replace(/\$([A-Z][A-Z0-9_]*)/g, (all, id: string) => (known.has(id) ? (values[id] ?? "") : all));
}
