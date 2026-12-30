import type { QuestionItem, QuestionResponse } from "./types";

export interface AnswerDraft {
  selected: string[];
  text: string;
  yes?: boolean;
}

export const emptyAnswer = (): AnswerDraft => ({ selected: [], text: "" });

export function isAnswered(q: QuestionItem, a: AnswerDraft | undefined): boolean {
  if (!a) return false;
  switch (q.type) {
    case "yes_no":
      return a.yes !== undefined;
    case "single_choice":
    case "multi_choice":
      return a.selected.length > 0 || a.text.trim() !== "";
    default:
      return a.text.trim() !== "";
  }
}

export function toResponse(q: QuestionItem, a: AnswerDraft): QuestionResponse {
  const r: QuestionResponse = { request_id: q.id };
  if (q.type === "yes_no") r.yes = a.yes;
  else if (q.type === "single_choice" || q.type === "multi_choice") {
    if (a.selected.length) r.selected_ids = a.selected;
    if (a.text.trim()) r.fill_in_text = a.text.trim();
  } else r.fill_in_text = a.text.trim();
  return r;
}

export function toggleChoice(q: QuestionItem, a: AnswerDraft, id: string): AnswerDraft {
  if (q.type !== "multi_choice") return { ...a, selected: [id], text: "" };
  const selected = a.selected.includes(id)
    ? a.selected.filter((x) => x !== id)
    : [...a.selected, id];
  return { ...a, selected };
}
