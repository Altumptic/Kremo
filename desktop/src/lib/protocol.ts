// Decodes the SSE envelope {type, payload} emitted by the Go core into a
// typed event. Unknown or malformed events decode to null.
import type { Message, PermissionRequest, QuestionRequest, Session } from "./types";

export type Change = "created" | "updated" | "deleted";

export type AppEvent =
  | { kind: "message"; change: Change; message: Message }
  | { kind: "session"; change: Change; session: Session }
  | { kind: "permission"; request: PermissionRequest }
  | { kind: "permission_resolved"; toolCallId: string }
  | { kind: "question"; request: QuestionRequest }
  | { kind: "question_resolved"; batchId: string }
  | { kind: "run_complete"; sessionId: string; runId: string; error: string; cancelled: boolean }
  | { kind: "agent_error"; sessionId: string; message: string }
  | { kind: "mcp_changed" }
  | { kind: "skills_changed" }
  | { kind: "config_changed" }
  /** The provider refused for now, and the core tries again by itself. */
  | { kind: "retry"; sessionId: string; reason: string }
  | { kind: "queue"; sessionId: string; prompts: string[] }
  | { kind: "resync" };

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function parseEvent(raw: unknown): AppEvent | null {
  if (!isObj(raw)) return null;
  const type = str(raw.type);
  if (type === "resync") return { kind: "resync" };

  const inner = raw.payload;
  if (!isObj(inner) || !isObj(inner.payload)) return null;
  const change = str(inner.type) as Change;
  const p = inner.payload;

  switch (type) {
    case "message":
      if (!str(p.id) || !str(p.session_id)) return null;
      return { kind: "message", change, message: p as unknown as Message };
    case "session":
      if (!str(p.id)) return null;
      return { kind: "session", change, session: p as unknown as Session };
    case "permission_request":
      if (!str(p.id)) return null;
      return { kind: "permission", request: p as unknown as PermissionRequest };
    case "permission_notification":
      // A notification that neither grants, denies, nor cancels only says
      // that a request is pending.
      if (!(p.granted || p.denied || p.cancelled)) return null;
      return { kind: "permission_resolved", toolCallId: str(p.tool_call_id) };
    case "question_batch_request":
      if (!str(p.id) || !Array.isArray(p.questions)) return null;
      return { kind: "question", request: p as unknown as QuestionRequest };
    case "question_batch_notification":
      return { kind: "question_resolved", batchId: str(p.batch_id) };
    case "run_complete":
      return {
        kind: "run_complete",
        sessionId: str(p.session_id),
        runId: str(p.run_id),
        error: str(p.error),
        cancelled: p.cancelled === true,
      };
    case "agent_event":
      if (str(p.type) === "retrying") return { kind: "retry", sessionId: str(p.session_id), reason: str(p.progress) };
      if (str(p.type) !== "error") return null;
      return { kind: "agent_error", sessionId: str(p.session_id), message: str(p.error) };
    case "mcp_event":
      return { kind: "mcp_changed" };
    case "skills_event":
      return { kind: "skills_changed" };
    case "config_changed":
      return { kind: "config_changed" };
    case "prompt_queue_changed":
      return {
        kind: "queue",
        sessionId: str(p.session_id),
        prompts: Array.isArray(p.prompts) ? p.prompts.filter((x) => typeof x === "string") : [],
      };
    default:
      return null;
  }
}
