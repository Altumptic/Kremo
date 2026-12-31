// Pure state of sessions, messages, running turns and pending prompts.
import type { AppEvent } from "./protocol";
import type { Message, PermissionRequest, QuestionRequest, Session } from "./types";

export interface ChatState {
  sessions: Session[];
  messages: Record<string, Message[]>;
  /** Message ids changed by events since a load started, per session. */
  loading: Record<string, { touched: string[] }>;
  /** Run ids this window started and has not seen finish, per session. */
  runs: Record<string, string[]>;
  serverBusy: Record<string, boolean>;
  /** Messages that wait for the current answer to end. */
  queued: Record<string, string[]>;
  /** Why the core is trying a session's request again. */
  retrying: Record<string, string>;
  permissions: PermissionRequest[];
  questions: QuestionRequest[];
  /** Deleted chats: a late event about one must not bring it back. */
  gone: string[];
}

export const initialChatState: ChatState = {
  sessions: [],
  messages: {},
  loading: {},
  runs: {},
  serverBusy: {},
  queued: {},
  retrying: {},
  permissions: [],
  questions: [],
  gone: [],
};

export type ChatAction =
  | { type: "event"; event: AppEvent }
  /** The screen locked: forget everything. */
  | { type: "reset" }
  | { type: "sessions"; sessions: Session[] }
  | { type: "load_start"; sessionId: string }
  | { type: "load_done"; sessionId: string; messages: Message[] }
  | { type: "load_failed"; sessionId: string }
  | { type: "run_started"; sessionId: string; runId: string }
  | { type: "run_failed"; sessionId: string; runId: string }
  | { type: "busy_checked"; sessionId: string; busy: boolean }
  | { type: "session_removed"; sessionId: string }
  /** The core refused to delete it. */
  | { type: "session_kept"; sessionId: string }
  | { type: "permission_done"; id: string }
  | { type: "question_done"; id: string };

export const isBusy = (s: ChatState, sessionId: string): boolean =>
  Boolean(sessionId) && ((s.runs[sessionId]?.length ?? 0) > 0 || Boolean(s.serverBusy[sessionId]));

export const busySessionIds = (s: ChatState): string[] => {
  const ids = new Set([...Object.keys(s.runs), ...Object.keys(s.serverBusy)]);
  return [...ids].filter((id) => isBusy(s, id)).sort();
};

const upsertById = <T extends { id: string }>(list: T[], item: T, atStart = false): T[] => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return atStart ? [item, ...list] : [...list, item];
  const next = list.slice();
  next[i] = { ...next[i], ...item };
  return next;
};

const without = <V>(rec: Record<string, V>, key: string): Record<string, V> => {
  if (!(key in rec)) return rec;
  const next = { ...rec };
  delete next[key];
  return next;
};

const topLevel = (s: Session) => !s.parent_session_id;

function applyEvent(state: ChatState, event: AppEvent): ChatState {
  switch (event.kind) {
    case "message": {
      const { message, change } = event;
      const sid = message.session_id;
      const current = state.messages[sid];
      const load = state.loading[sid];
      if (!current && !load) return state;
      const list =
        change === "deleted"
          ? (current ?? []).filter((m) => m.id !== message.id)
          : upsertById(current ?? [], message);
      // An emptied message is the start of another attempt, not its answer.
      const answers = message.role === "assistant" && (message.parts ?? []).some((p) => p.type !== "finish" && p.type !== "step_start");
      return {
        ...state,
        retrying: answers ? without(state.retrying, sid) : state.retrying,
        messages: { ...state.messages, [sid]: list },
        loading: load
          ? { ...state.loading, [sid]: { touched: [...load.touched, message.id] } }
          : state.loading,
      };
    }
    case "session": {
      const { session, change } = event;
      if (change === "deleted") return removeSession(state, session.id);
      if (!topLevel(session) || state.gone.includes(session.id)) return state;
      return { ...state, sessions: upsertById(state.sessions, session, true) };
    }
    case "permission":
      return { ...state, permissions: upsertById(state.permissions, event.request) };
    case "permission_resolved":
      return {
        ...state,
        permissions: state.permissions.filter((p) => p.tool_call_id !== event.toolCallId),
      };
    case "question":
      return { ...state, questions: upsertById(state.questions, event.request) };
    case "question_resolved":
      return { ...state, questions: state.questions.filter((q) => q.id !== event.batchId) };
    case "run_complete": {
      const runs = (state.runs[event.sessionId] ?? []).filter((r) => r !== event.runId);
      return {
        ...state,
        runs: runs.length
          ? { ...state.runs, [event.sessionId]: runs }
          : without(state.runs, event.sessionId),
        serverBusy: without(state.serverBusy, event.sessionId),
        retrying: without(state.retrying, event.sessionId),
      };
    }
    case "retry":
      return { ...state, retrying: { ...state.retrying, [event.sessionId]: event.reason } };
    case "queue":
      return { ...state, queued: { ...state.queued, [event.sessionId]: event.prompts } };
    default:
      return state;
  }
}

function removeSession(state: ChatState, id: string): ChatState {
  return {
    ...state,
    sessions: state.sessions.filter((s) => s.id !== id),
    messages: without(state.messages, id),
    loading: without(state.loading, id),
    runs: without(state.runs, id),
    serverBusy: without(state.serverBusy, id),
    queued: without(state.queued, id),
    retrying: without(state.retrying, id),
    permissions: state.permissions.filter((p) => p.session_id !== id),
    questions: state.questions.filter((q) => q.session_id !== id),
    gone: state.gone.includes(id) ? state.gone : [...state.gone, id],
  };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "reset":
      return initialChatState;
    case "event":
      return applyEvent(state, action.event);
    case "sessions": {
      const sessions = action.sessions.filter((s) => topLevel(s) && !state.gone.includes(s.id));
      const serverBusy: Record<string, boolean> = {};
      for (const s of sessions) if (s.is_busy) serverBusy[s.id] = true;
      return { ...state, sessions, serverBusy };
    }
    case "load_start":
      return { ...state, loading: { ...state.loading, [action.sessionId]: { touched: [] } } };
    case "load_done": {
      const sid = action.sessionId;
      const load = state.loading[sid];
      if (!load) return state;
      // Events that arrived while the request was in flight are newer than
      // what it returned.
      let list = action.messages;
      const current = state.messages[sid] ?? [];
      for (const id of new Set(load.touched)) {
        const live = current.find((m) => m.id === id);
        list = live ? upsertById(list, live) : list.filter((m) => m.id !== id);
      }
      return {
        ...state,
        messages: { ...state.messages, [sid]: list },
        loading: without(state.loading, sid),
      };
    }
    case "load_failed":
      return { ...state, loading: without(state.loading, action.sessionId) };
    case "run_started":
      return {
        ...state,
        runs: {
          ...state.runs,
          [action.sessionId]: [...(state.runs[action.sessionId] ?? []), action.runId],
        },
      };
    case "run_failed": {
      const runs = (state.runs[action.sessionId] ?? []).filter((r) => r !== action.runId);
      return {
        ...state,
        runs: runs.length
          ? { ...state.runs, [action.sessionId]: runs }
          : without(state.runs, action.sessionId),
      };
    }
    case "busy_checked":
      return action.busy
        ? { ...state, serverBusy: { ...state.serverBusy, [action.sessionId]: true } }
        : {
            ...state,
            runs: without(state.runs, action.sessionId),
            serverBusy: without(state.serverBusy, action.sessionId),
            retrying: without(state.retrying, action.sessionId),
          };
    case "session_removed":
      return removeSession(state, action.sessionId);
    case "session_kept":
      return { ...state, gone: state.gone.filter((id) => id !== action.sessionId) };
    case "permission_done":
      return { ...state, permissions: state.permissions.filter((p) => p.id !== action.id) };
    case "question_done":
      return { ...state, questions: state.questions.filter((q) => q.id !== action.id) };
  }
}
