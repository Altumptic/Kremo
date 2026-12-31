import { describe, expect, it } from "vitest";
import { chatReducer, initialChatState, isBusy, type ChatAction, type ChatState } from "./chatState";
import type { Message, Session } from "./types";

const run = (...actions: ChatAction[]): ChatState => actions.reduce(chatReducer, initialChatState);

const msg = (id: string, text: string): Message => ({
  id,
  session_id: "s",
  role: "assistant",
  parts: [{ type: "text", data: { text } }],
});

const event = (m: Message, change: "created" | "updated" | "deleted" = "updated"): ChatAction => ({
  type: "event",
  event: { kind: "message", change, message: m },
});

describe("messages", () => {
  it("keeps what arrived while the history was loading", () => {
    const state = run(
      { type: "load_start", sessionId: "s" },
      event(msg("2", "new")),
      { type: "load_done", sessionId: "s", messages: [msg("1", "a"), msg("2", "old")] },
    );
    expect(state.messages.s.map((m) => m.parts?.[0].data?.text)).toEqual(["a", "new"]);
  });

  it("applies deletions and ignores sessions that are not open", () => {
    const state = run(
      { type: "load_start", sessionId: "s" },
      { type: "load_done", sessionId: "s", messages: [msg("1", "a")] },
      event(msg("1", "a"), "deleted"),
      event({ ...msg("9", "x"), session_id: "other" }),
    );
    expect(state.messages.s).toEqual([]);
    expect(state.messages.other).toBeUndefined();
  });
});

describe("busy sessions", () => {
  const complete = (runId: string): ChatAction => ({
    type: "event",
    event: { kind: "run_complete", sessionId: "s", runId, error: "", cancelled: false },
  });

  it("stays busy until its own run ends", () => {
    const started = run({ type: "run_started", sessionId: "s", runId: "r1" });
    expect(isBusy(chatReducer(started, complete("other")), "s")).toBe(true);
    expect(isBusy(chatReducer(started, complete("r1")), "s")).toBe(false);
  });

  it("is cleared by a failed send or an idle check", () => {
    const started = run({ type: "run_started", sessionId: "s", runId: "r1" });
    expect(isBusy(chatReducer(started, { type: "run_failed", sessionId: "s", runId: "r1" }), "s")).toBe(false);
    expect(isBusy(chatReducer(started, { type: "busy_checked", sessionId: "s", busy: false }), "s")).toBe(false);
  });
});

describe("prompts", () => {
  it("queues prompts and removes them when resolved", () => {
    const request = (id: string) => ({
      type: "event" as const,
      event: {
        kind: "permission" as const,
        request: {
          id,
          session_id: "s",
          tool_call_id: `t-${id}`,
          tool_name: "bash",
          description: "",
          action: "",
          params: {},
          path: "",
        },
      },
    });
    const state = run(request("a"), request("b"), request("a"), {
      type: "event",
      event: { kind: "permission_resolved", toolCallId: "t-a" },
    });
    expect(state.permissions.map((p) => p.id)).toEqual(["b"]);
  });

  it("forgets everything about a deleted session", () => {
    const state = run(
      { type: "sessions", sessions: [{ id: "s", title: "t" }] },
      { type: "run_started", sessionId: "s", runId: "r" },
      { type: "session_removed", sessionId: "s" },
    );
    expect(state.sessions).toEqual([]);
    expect(isBusy(state, "s")).toBe(false);
  });
});

describe("a run", () => {
  const event = (e: Extract<ChatAction, { type: "event" }>["event"]): ChatAction => ({ type: "event", event: e });
  const answer = (parts: { type: string }[]) =>
    event({ kind: "message", change: "updated", message: { id: "m", role: "assistant", session_id: "s", parts } });
  const start: ChatAction[] = [
    { type: "load_start", sessionId: "s" },
    { type: "load_done", sessionId: "s", messages: [] },
  ];

  it("says why it is trying again until an answer comes", () => {
    const retry = event({ kind: "retry", sessionId: "s", reason: "Overloaded" });
    expect(run(...start, retry, answer([])).retrying.s).toBe("Overloaded");
    expect(run(...start, retry, answer([{ type: "text" }])).retrying.s).toBeUndefined();
    expect(run(...start, retry, event({ kind: "run_complete", sessionId: "s", runId: "r", error: "", cancelled: false })).retrying.s).toBeUndefined();
  });

  it("stays busy while a queued message has not been answered", () => {
    const done = event({ kind: "run_complete", sessionId: "s", runId: "1", error: "", cancelled: false });
    const both: ChatAction[] = [{ type: "run_started", sessionId: "s", runId: "1" }, { type: "run_started", sessionId: "s", runId: "2" }];
    const state = run(...both, event({ kind: "queue", sessionId: "s", prompts: ["next"] }), done);
    expect(isBusy(state, "s")).toBe(true);
    expect(state.queued.s).toEqual(["next"]);
  });
});

describe("deleting a chat", () => {
  const updated = (id: string): ChatAction => ({
    type: "event",
    event: { kind: "session", change: "updated", session: { id, title: id } as Session },
  });
  const ids = (s: ChatState) => s.sessions.map((x) => x.id);

  it("is not undone by a late event or an older list", () => {
    const gone = [updated("a"), updated("b"), { type: "session_removed", sessionId: "a" }] as ChatAction[];
    expect(ids(run(...gone, updated("a")))).toEqual(["b"]);
    const list: ChatAction = { type: "sessions", sessions: [{ id: "a" }, { id: "b" }] as Session[] };
    expect(ids(run(...gone, list))).toEqual(["b"]);
    expect(ids(run(...gone, { type: "session_kept", sessionId: "a" }, list))).toEqual(["a", "b"]);
  });
});
