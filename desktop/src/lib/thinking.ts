// Finds the thoughts a model writes into its answer: between <think> tags, or
// as talk to itself before it takes a step.
import { partsOf, partText } from "./parts";
import { isPlan } from "./plan";
import type { Message, MessagePart } from "./types";

/** Takes what stands between think tags at the start of a text out of it. */
export function splitThinking(text: string): { thinking: string; text: string } {
  const open = /^\s*<(think|thinking|thought)>/i.exec(text);
  if (open) {
    const rest = text.slice(open[0].length);
    const end = new RegExp(`</${open[1]}>`, "i").exec(rest);
    // Without an end it is still being written.
    if (!end) return { thinking: rest.trim(), text: "" };
    return { thinking: rest.slice(0, end.index).trim(), text: rest.slice(end.index + end[0].length).trimStart() };
  }
  // Some servers swallow the first tag.
  const lone = /^([^`]*?)\n\s*<\/think(?:ing)?>\s*\n/i.exec(text);
  return lone ? { thinking: lone[1].trim(), text: text.slice(lone[0].length).trimStart() } : { thinking: "", text };
}

/** Shows more than words, so it is meant for the person. */
const SHOWS = /!\[[^\]]*\]\(|```|^\s*\|.*\|\s*$/m;

/** The texts that only lead to the steps after them in the same message. */
export function asides(message: Message): Set<MessagePart> {
  const out = new Set<MessagePart>();
  if (message.role !== "assistant") return out;
  const parts = partsOf(message);
  const last = parts.map((p) => p.type).lastIndexOf("tool_call");
  parts.slice(0, Math.max(0, last)).forEach((p) => {
    const text = partText(p, "text");
    if (p.type === "text" && text && !isPlan(text) && !SHOWS.test(text)) out.add(p);
  });
  return out;
}

/** One plain line of a text, for the head of a fold. */
export const firstLine = (text: string): string =>
  (text.split("\n").find((l) => l.trim()) ?? "").replace(/^[#>*\-\s]+|[*_`]/g, "").trim();
