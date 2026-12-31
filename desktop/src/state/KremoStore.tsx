// Connection to the Go core and the state both windows render from. It lives
// above the views, so switching tabs never loses anything.
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import * as bridge from "../lib/bridge";
import { api } from "../lib/api";
import {
  busySessionIds,
  chatReducer,
  initialChatState,
  isBusy,
  type ChatState,
} from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { parseEvent } from "../lib/protocol";
import { settings } from "../lib/settings";
import { signal } from "../lib/signal";
import { loadState, updateState } from "../lib/storage";
import type {
  AgentInfo,
  DaemonInfo,
  KremoConfig,
  PermissionRequest,
  QuestionRequest,
  QuestionResponse,
  SelectedModel,
} from "../lib/types";
import { useUi } from "./ui";

export type Role = "main" | "widget";

export type Phase =
  | { status: "booting"; step: string }
  | { status: "ready" }
  | { status: "failed"; error: string };

interface Store {
  phase: Phase;
  daemon: DaemonInfo | null;
  workspaceId: string;
  config: KremoConfig | null;
  agent: AgentInfo | null;
  activeModel: string;
  streamConnected: boolean;
  chat: ChatState;
  sessionId: string;
  /** Bumped when the core reports MCP or skill changes. */
  mcpTick: number;
  skillsTick: number;
  retry: () => void;
  refreshConfig: () => Promise<void>;
  selectSession: (id: string) => void;
  createSession: (title?: string) => Promise<string>;
  deleteSession: (id: string) => Promise<void>;
  /**
   * Sends a prompt to the selected session, creating one if needed. When it
   * is not accepted, failedIn names the session to restore the draft to.
   */
  send: (text: string, title?: string) => Promise<{ failedIn: string | null }>;
  cancel: () => Promise<void>;
  resolvePermission: (
    request: PermissionRequest,
    action: "allow" | "allow_session" | "deny",
  ) => Promise<void>;
  answerQuestion: (request: QuestionRequest, responses: QuestionResponse[]) => Promise<void>;
  dismissQuestion: (request: QuestionRequest) => Promise<void>;
  setModel: (model: SelectedModel) => Promise<void>;
  applyProviderChange: () => Promise<void>;
  /** Changes a preference the agent itself follows. */
  setOption: (key: "language" | "default_mode", value: string) => Promise<void>;
}

const StoreContext = createContext<Store | null>(null);

export function useKremo(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useKremo outside KremoProvider");
  return ctx;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BOOT_ATTEMPTS = 60;
const sessionKey = (role: Role) =>
  role === "widget" ? "widgetSessionByProject" : "sessionByProject";

export const KremoProvider: React.FC<{ role: Role; children: React.ReactNode }> = ({
  role,
  children,
}) => {
  const { notify } = useUi();
  const [phase, setPhase] = useState<Phase>({ status: "booting", step: tr("Starting the core", "Запускаю ядро") });
  const [daemon, setDaemon] = useState<DaemonInfo | null>(null);
  const [workspaceId, setWorkspaceId] = useState("");
  const [config, setConfig] = useState<KremoConfig | null>(null);
  const [agent, setAgent] = useState<AgentInfo | null>(null);
  const [storedModel] = useState(() => loadState().activeModel);
  const [chat, dispatch] = useReducer(chatReducer, initialChatState);
  const [sessionId, setSessionId] = useState("");
  const [streamConnected, setStreamConnected] = useState(false);
  const [mcpTick, setMcpTick] = useState(0);
  const [skillsTick, setSkillsTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  /** Bumped when events may have been missed. */
  const [syncTick, setSyncTick] = useState(0);

  const projectRef = useRef("");
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const sendingRef = useRef(false);

  const report = useCallback(
    (what: string, e: unknown) => notify("error", `${what}: ${errorMessage(e)}`),
    [notify],
  );

  const selectSession = useCallback(
    (id: string) => {
      sessionRef.current = id;
      setSessionId(id);
      const project = projectRef.current;
      if (project) {
        updateState((s) => ({ [sessionKey(role)]: { ...s[sessionKey(role)], [project]: id } }));
      }
    },
    [role],
  );

  const refreshConfig = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const [cfg, info] = await Promise.all([
        api.getConfig(workspaceId),
        api.getAgent(workspaceId),
      ]);
      setConfig(cfg);
      setAgent(info);
    } catch (e) {
      report(tr("Could not read the configuration", "Не вдалося прочитати налаштування"), e);
    }
  }, [workspaceId, report]);

  const refreshSessions = useCallback(
    async (wid: string) => {
      const sessions = (await api.listSessions(wid)) ?? [];
      dispatch({ type: "sessions", sessions });
      return sessions;
    },
    [],
  );

  // Boot: wait for the core, open the workspace, listen, then stream.
  useEffect(() => {
    let cancelled = false;
    const subscriptions: { dispose: () => void }[] = [];

    const boot = async () => {
      setPhase({ status: "booting", step: tr("Starting the core", "Запускаю ядро") });
      let info: DaemonInfo | null = null;
      for (let i = 0; i < BOOT_ATTEMPTS && !cancelled; i++) {
        info = await bridge.getDaemonInfo();
        if (cancelled) return;
        setDaemon(info);
        if (info.running || info.error) break;
        await sleep(300);
      }
      if (cancelled || !info) return;
      if (!info.running) {
        throw new Error(info.error ?? tr("The local core did not answer in time.", "Локальне ядро не відповіло вчасно."));
      }

      setPhase({ status: "booting", step: tr("Opening the project", "Відкриваю проєкт") });
      const { id } = await api.openWorkspace(info.cwd, info.client_id);
      if (cancelled) return;
      projectRef.current = info.cwd;

      const events = bridge.subscribe<unknown>("kremo-event", (raw) => {
        const event = parseEvent(raw);
        if (!event) return;
        switch (event.kind) {
          case "resync":
            setSyncTick((n) => n + 1);
            break;
          case "mcp_changed":
            setMcpTick((n) => n + 1);
            break;
          case "skills_changed":
            setSkillsTick((n) => n + 1);
            break;
          case "config_changed":
            void Promise.all([api.getConfig(id), api.getAgent(id)]).then(
              ([cfg, agentInfo]) => {
                setConfig(cfg);
                setAgent(agentInfo);
                setMcpTick((n) => n + 1);
                setSkillsTick((n) => n + 1);
              },
              (e) => report(tr("Could not reload the configuration", "Не вдалося оновити налаштування"), e),
            );
            break;
          case "agent_error":
            notify("error", event.message || tr("Kemchyk reported an error.", "Кемчик повідомив про помилку."));
            break;
          default:
            dispatch({ type: "event", event });
            if (role === "main" && (event.kind === "permission" || event.kind === "question")) signal();
            if (event.kind === "run_complete") {
              if (event.error && !event.cancelled) notify("error", event.error);
              if (role === "main" && !event.cancelled) signal();
              // A queued prompt may already be running.
              setTimeout(() => {
                void api.getAgentSession(id, event.sessionId).then(
                  (s) => {
                    if (s.is_busy) {
                      dispatch({ type: "busy_checked", sessionId: event.sessionId, busy: true });
                    }
                  },
                  () => undefined,
                );
              }, 400);
            }
        }
      });
      let opened = false;
      const status = bridge.subscribe<{ connected: boolean }>("kremo-stream", (s) => {
        setStreamConnected(s.connected);
        if (s.connected) {
          if (opened) setSyncTick((n) => n + 1);
          opened = true;
        }
      });
      subscriptions.push(events, status);
      await Promise.all([events.ready, status.ready]);
      if (cancelled) return;
      await bridge.startSseStream(id);

      // Fails without a configured provider, which the UI handles.
      await api.initAgent(id).catch(() => undefined);
      const [cfg, agentInfo, sessions] = await Promise.all([
        api.getConfig(id),
        api.getAgent(id),
        refreshSessions(id),
      ]);
      if (cancelled) return;
      setConfig(cfg);
      setAgent(agentInfo);
      const remembered = loadState()[sessionKey(role)][info.cwd];
      const initial = role === "main" && settings().startPage === "new"
        ? ""
        : sessions.some((s) => s.id === remembered)
        ? remembered
        : role === "main"
          ? (sessions[0]?.id ?? "")
          : "";
      selectSession(initial);
      setWorkspaceId(id);
      setStreamConnected(true);
      setPhase({ status: "ready" });
    };

    boot().catch((e) => {
      if (!cancelled) setPhase({ status: "failed", error: errorMessage(e) });
    });
    return () => {
      cancelled = true;
      subscriptions.forEach((s) => s.dispose());
    };
  }, [attempt, role, notify, report, refreshSessions, selectSession]);

  // Watch the core process.
  useEffect(() => {
    if (phase.status !== "ready") return;
    const timer = setInterval(() => {
      void bridge.getDaemonInfo().then(setDaemon, () => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [phase.status]);

  // Load the selected conversation, again after missed events.
  useEffect(() => {
    if (!workspaceId || !sessionId) return;
    dispatch({ type: "load_start", sessionId });
    api.listMessages(workspaceId, sessionId).then(
      (messages) => dispatch({ type: "load_done", sessionId, messages: messages ?? [] }),
      (e) => {
        dispatch({ type: "load_failed", sessionId });
        report(tr("Could not load the conversation", "Не вдалося відкрити чат"), e);
      },
    );
  }, [workspaceId, sessionId, syncTick, report]);

  useEffect(() => {
    if (!workspaceId || syncTick === 0) return;
    void refreshSessions(workspaceId).catch((e) => report(tr("Could not reload sessions", "Не вдалося оновити список чатів"), e));
    void refreshConfig();
    setMcpTick((n) => n + 1);
  }, [syncTick, workspaceId, refreshSessions, refreshConfig, report]);

  // A lost end-of-run event must not leave a session "running" for good: two
  // idle answers in a row clear it.
  const busyKey = busySessionIds(chat).join(",");
  useEffect(() => {
    if (!workspaceId || !busyKey) return;
    const idle = new Set<string>();
    const timer = setInterval(() => {
      for (const sid of busyKey.split(",")) {
        api.getAgentSession(workspaceId, sid).then(
          (s) => {
            if (s.is_busy) idle.delete(sid);
            else if (idle.has(sid)) {
              dispatch({ type: "busy_checked", sessionId: sid, busy: false });
            } else idle.add(sid);
          },
          () => undefined,
        );
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [workspaceId, busyKey]);

  const createSession = useCallback(
    async (title = tr("New chat", "Новий чат")) => {
      if (!workspaceId) return "";
      try {
        const session = await api.createSession(workspaceId, title);
        dispatch({ type: "event", event: { kind: "session", change: "created", session } });
        selectSession(session.id);
        return session.id;
      } catch (e) {
        report(tr("Could not create a session", "Не вдалося створити чат"), e);
        return "";
      }
    },
    [workspaceId, selectSession, report],
  );

  const deleteSession = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      try {
        await api.deleteSession(workspaceId, id);
      } catch (e) {
        report(tr("Could not delete the session", "Не вдалося видалити чат"), e);
        return;
      }
      dispatch({ type: "session_removed", sessionId: id });
      updateState((s) => {
        const drafts = { ...s.drafts };
        delete drafts[id];
        return { drafts };
      });
      if (sessionRef.current === id) {
        selectSession(chatRef.current.sessions.find((s) => s.id !== id)?.id ?? "");
      }
    },
    [workspaceId, selectSession, report],
  );

  const send = useCallback(
    async (text: string, title?: string) => {
      const refused = { failedIn: sessionRef.current };
      if (!workspaceId || !text.trim() || sendingRef.current) return refused;
      if (isBusy(chatRef.current, sessionRef.current)) return refused;
      sendingRef.current = true;
      try {
        const sid =
          sessionRef.current ||
          (await createSession(title ?? text.trim().split("\n")[0].slice(0, 48)));
        if (!sid) return refused;
        const runId = crypto.randomUUID();
        dispatch({ type: "run_started", sessionId: sid, runId });
        try {
          await api.sendPrompt(workspaceId, sid, text.trim(), runId);
          return { failedIn: null };
        } catch (e) {
          dispatch({ type: "run_failed", sessionId: sid, runId });
          report(tr("The prompt was not sent", "Повідомлення не надіслано"), e);
          return { failedIn: sid };
        }
      } finally {
        sendingRef.current = false;
      }
    },
    [workspaceId, createSession, report],
  );

  const cancel = useCallback(async () => {
    const sid = sessionRef.current;
    if (!workspaceId || !sid) return;
    try {
      await api.cancel(workspaceId, sid);
    } catch (e) {
      report(tr("Could not stop the run", "Не вдалося зупинити"), e);
    }
  }, [workspaceId, report]);

  const resolvePermission = useCallback(
    async (request: PermissionRequest, action: "allow" | "allow_session" | "deny") => {
      if (!workspaceId) return;
      try {
        await api.resolvePermission(workspaceId, request, action);
        dispatch({ type: "permission_done", id: request.id });
      } catch (e) {
        report(tr("The permission answer was not delivered", "Відповідь на запит дозволу не дійшла"), e);
      }
    },
    [workspaceId, report],
  );

  const answerQuestion = useCallback(
    async (request: QuestionRequest, responses: QuestionResponse[]) => {
      if (!workspaceId) return;
      try {
        await api.answerQuestion(workspaceId, request.id, responses);
        dispatch({ type: "question_done", id: request.id });
      } catch (e) {
        report(tr("The answer was not delivered", "Відповідь не дійшла"), e);
      }
    },
    [workspaceId, report],
  );

  const dismissQuestion = useCallback(
    async (request: QuestionRequest) => {
      if (!workspaceId) return;
      try {
        await api.cancelQuestion(workspaceId, request.id);
        dispatch({ type: "question_done", id: request.id });
      } catch (e) {
        report(tr("Could not dismiss the question", "Не вдалося пропустити питання"), e);
      }
    },
    [workspaceId, report],
  );

  /** Rebuilds the agent from the current configuration. */
  const applyProviderChange = useCallback(async () => {
    if (!workspaceId) return;
    try {
      await api.initAgent(workspaceId);
      await api.updateAgent(workspaceId);
    } catch {
      // Expected until a usable model is selected.
    }
    await refreshConfig();
  }, [workspaceId, refreshConfig]);

  const setModel = useCallback(
    async (model: SelectedModel) => {
      if (!workspaceId) return;
      try {
        await api.setModel(workspaceId, model);
        await applyProviderChange();
        notify("success", `${tr("Model", "Модель")}: ${model.provider}/${model.model}`);
      } catch (e) {
        report(tr("Could not switch the model", "Не вдалося змінити модель"), e);
      }
    },
    [workspaceId, applyProviderChange, notify, report],
  );

  const setOption = useCallback(
    async (key: "language" | "default_mode", value: string) => {
      if (!workspaceId) return;
      try {
        await api.setOption(workspaceId, key, value);
      } catch (e) {
        report(tr("Could not save the setting", "Не вдалося зберегти налаштування"), e);
      }
      await refreshConfig();
    },
    [workspaceId, refreshConfig, report],
  );

  const selected = agent?.model_cfg?.model ? agent.model_cfg : config?.models?.large;
  const activeModel = selected?.model
    ? `${selected.provider}/${selected.model}`
    : config
      ? ""
      : storedModel;

  useEffect(() => {
    if (config) updateState(() => ({ activeModel }));
  }, [config, activeModel]);

  const retry = useCallback(() => {
    setPhase({ status: "booting", step: tr("Restarting the core", "Перезапускаю ядро") });
    setWorkspaceId("");
    void bridge
      .restartCore()
      .then(() => setAttempt((n) => n + 1))
      .catch((e) => setPhase({ status: "failed", error: errorMessage(e) }));
  }, []);

  const value = useMemo<Store>(
    () => ({
      phase,
      daemon,
      workspaceId,
      config,
      agent,
      activeModel,
      streamConnected,
      chat,
      sessionId,
      mcpTick,
      skillsTick,
      retry,
      refreshConfig,
      selectSession,
      createSession,
      deleteSession,
      send,
      cancel,
      resolvePermission,
      answerQuestion,
      dismissQuestion,
      setModel,
      applyProviderChange,
      setOption,
    }),
    [
      phase, daemon, workspaceId, config, agent, activeModel, streamConnected, chat, sessionId,
      mcpTick, skillsTick, retry, refreshConfig, selectSession, createSession, deleteSession,
      send, cancel, resolvePermission, answerQuestion, dismissQuestion, setModel,
      applyProviderChange, setOption,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};
