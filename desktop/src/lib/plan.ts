// The plan Kemchyk hands over at the end of the planning mode. The markers are
// the core's (internal/plan/markers.go).
import { messageText, partsOf, partText } from "./parts";
import type { Message } from "./types";

const READY = "<!-- KREMO_PLAN_READY -->";

export const isPlan = (text: string): boolean => text.includes("<!-- KREMO_PLAN_");

/** Whether the chat ends with a complete plan that waits for a decision. */
export function planReady(messages: Message[]): boolean {
  const last = messages.at(-1);
  return (
    last?.role === "assistant" &&
    messageText(last) !== "" &&
    partsOf(last).some((p) => p.type === "text" && partText(p, "text").includes(READY))
  );
}
