import { describe, expect, it } from "vitest";
import { parseEvent } from "./protocol";

const envelope = (type: string, payload: unknown, change = "created") => ({
  type,
  payload: { type: change, payload },
});

describe("parseEvent", () => {
  it("decodes messages and sessions", () => {
    const m = { id: "m1", session_id: "s1", role: "user", parts: [] };
    expect(parseEvent(envelope("message", m, "updated"))).toEqual({
      kind: "message",
      change: "updated",
      message: m,
    });
    expect(parseEvent(envelope("session", { id: "s1" }))?.kind).toBe("session");
  });

  it("decodes prompts and their resolution", () => {
    expect(parseEvent(envelope("permission_request", { id: "p" }))?.kind).toBe("permission");
    expect(parseEvent(envelope("question_batch_request", { id: "q", questions: [] }))?.kind).toBe(
      "question",
    );
    expect(parseEvent(envelope("question_batch_notification", { batch_id: "q" }))).toEqual({
      kind: "question_resolved",
      batchId: "q",
    });
    expect(parseEvent(envelope("permission_notification", { tool_call_id: "t" }))).toBeNull();
    expect(
      parseEvent(envelope("permission_notification", { tool_call_id: "t", denied: true })),
    ).toEqual({ kind: "permission_resolved", toolCallId: "t" });
  });

  it("decodes run results, errors and resync", () => {
    expect(
      parseEvent(envelope("run_complete", { session_id: "s", run_id: "r", cancelled: true })),
    ).toEqual({ kind: "run_complete", sessionId: "s", runId: "r", error: "", cancelled: true });
    expect(parseEvent(envelope("agent_event", { type: "error", error: "boom" }))).toMatchObject({
      kind: "agent_error",
      message: "boom",
    });
    expect(parseEvent({ type: "resync", payload: { reason: "gap" } })).toEqual({ kind: "resync" });
  });

  it("ignores junk", () => {
    for (const junk of [null, "text", 4, {}, { type: "message" }, envelope("message", {}), envelope("nope", {})]) {
      expect(parseEvent(junk)).toBeNull();
    }
  });
});
