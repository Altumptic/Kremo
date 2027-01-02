// Pure helpers for rendering message parts.
import { tr } from "./i18n";
import { say } from "./ukrainian";
import type { Message, MessagePart } from "./types";

export interface ToolResultData {
  content: string;
  isError: boolean;
  /** JSON with what the tool did, such as the diff of an edit. */
  metadata: string;
  /** A picture that the tool answered with, as an address. */
  image: string;
}

const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
const dataUrl = (mime: string, data: string) => (PICTURE.test(mime) && data ? `data:${mime};base64,${data}` : "");

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const partsOf = (m: Message): MessagePart[] => (Array.isArray(m.parts) ? m.parts : []);

export const partText = (p: MessagePart, key: string): string => str(p.data?.[key]);

/** What the core adds to a summary for the model alone. */
const SUMMARY_NOTE = /\s*<compaction_info[\s\S]*?(<\/compaction_info>|$)/g;
/** Marks around the plan of the planning mode (internal/plan/markers.go). */
const PLAN_MARK = /<!-- KREMO_PLAN_(?:START|READY) -->/g;
export const withoutNotes = (text: string): string => text.replace(SUMMARY_NOTE, "").replace(PLAN_MARK, "").trim();

/** Concatenated visible text of a message. */
export function messageText(m: Message): string {
  return partsOf(m)
    .filter((p) => p.type === "text" && p.data?.hidden !== true)
    .map((p) => withoutNotes(partText(p, "text")))
    .filter(Boolean)
    .join("\n");
}

/** Error text of a finished-with-error message, or "". */
export function finishError(m: Message): string {
  const finish = partsOf(m).find((p) => p.type === "finish");
  const reason = str(finish?.data?.reason);
  if (reason === "max_tokens") {
    return tr("The answer reached the model's length limit and stops here. Ask to go on.", "Відповідь дійшла до межі довжини моделі й обривається тут. Попросіть продовжити.");
  }
  if (reason === "content_filter") {
    return tr("The provider's safety filter stopped the answer. Rephrase the task or choose another model.", "Відповідь зупинив фільтр безпеки провайдера. Перефразуйте завдання або виберіть іншу модель.");
  }
  if (!finish || reason !== "error") return "";
  const msg = say(str(finish.data?.message));
  const details = say(str(finish.data?.details));
  return [msg, details].filter(Boolean).join(": ") || tr("The model returned an error.", "Модель повернула помилку.");
}

export function indexToolResults(messages: Message[]): Map<string, ToolResultData> {
  const out = new Map<string, ToolResultData>();
  for (const m of messages) {
    for (const p of partsOf(m)) {
      if (p.type !== "tool_result") continue;
      const id = str(p.data?.tool_call_id);
      if (id) {
        out.set(id, {
          content: str(p.data?.content),
          isError: p.data?.is_error === true,
          metadata: str(p.data?.metadata),
          image: dataUrl(str(p.data?.mime_type), str(p.data?.data)),
        });
      }
    }
  }
  return out;
}

export function toolCallIds(messages: Message[]): Set<string> {
  const ids = new Set<string>();
  for (const m of messages) {
    for (const p of partsOf(m)) {
      if (p.type === "tool_call") ids.add(str(p.data?.id));
    }
  }
  return ids;
}

/** Messages that have something to show: tool results render inside their call. */
export function visibleMessages(messages: Message[]): Message[] {
  const called = toolCallIds(messages);
  return messages.filter((m) => {
    const parts = partsOf(m);
    // What the core writes to itself to go on.
    if (m.role === "user") return !parts.length || parts.some((p) => p.type !== "finish" && p.data?.hidden !== true);
    if (m.role !== "tool") return true;
    return parts.some((p) => p.type === "tool_result" && !called.has(str(p.data?.tool_call_id)));
  });
}

/** A one-line summary of a tool call's JSON input. */
export function toolSummary(input: string): string {
  if (!input) return "";
  try {
    const parsed: unknown = JSON.parse(input);
    if (parsed && typeof parsed === "object") {
      const o = parsed as Record<string, unknown>;
      for (const key of ["command", "file_path", "path", "pattern", "url", "query", "prompt", "note", "name"]) {
        if (typeof o[key] === "string" && o[key]) return clip(o[key] as string);
      }
      // The question tool carries its text one level down.
      const first: unknown = Array.isArray(o.questions) ? o.questions[0] : undefined;
      if (first && typeof first === "object" && "question" in first) {
        return clip(String(first.question));
      }
    }
  } catch {
    // Input is still streaming.
  }
  return clip(input);
}

function clip(s: string, max = 120): string {
  const line = s.split("\n", 1)[0];
  return line.length > max || s.includes("\n") ? `${line.slice(0, max)}…` : line;
}

export function prettyJson(input: string): string {
  try {
    return JSON.stringify(JSON.parse(input), null, 2);
  } catch {
    return input;
  }
}

export function diffClass(line: string): "diff-add" | "diff-del" | "" {
  if (line.startsWith("+")) return "diff-add";
  if (line.startsWith("-")) return "diff-del";
  return "";
}

export function headLines(text: string, max: number): { lines: string[]; hidden: number } {
  const lines = text.split("\n");
  return { lines: lines.slice(0, max), hidden: Math.max(0, lines.length - max) };
}

/** Whether another model goes on from the message before. */
export const changesModel = (before: Message | undefined, m: Message): boolean =>
  before?.role === "assistant" &&
  m.role === "assistant" &&
  Boolean(before.model && m.model) &&
  `${before.provider}/${before.model}` !== `${m.provider}/${m.model}`;
