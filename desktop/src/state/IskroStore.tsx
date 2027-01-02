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
import { api, ApiError, whenLocked } from "../lib/api";
import {
  busySessionIds,
  chatReducer,
  initialChatState,
  isBusy,
  type ChatState,
} from "../lib/chatState";
import { errorMessage } from "../lib/errors";
import { tr } from "../lib/i18n";
import { modelName } from "../lib/models";
import type { WorkMode } from "../lib/modes";
import { parseEvent, type AppEvent } from "../lib/protocol";
import { describePlace, joinRoots } from "../lib/places";
import { settings, useSettings } from "../lib/settings";
import { signal } from "../lib/signal";
import { keepDraftsPrivate, loadState, STORAGE_KEY, updateState } from "../lib/storage";
import { strataNow } from "../lib/strata";
import { baseName } from "../lib/time";
import type {
  ChatAgent,
  AgentInfo,
  Attachment,
  DaemonInfo,
  IskroConfig,
  LockState,
  OptionKey,
  OptionValue,
  Orchestrator,
  Strata,
  StrataLevel,
  PermissionMode,
  PermissionRequest,
  QuestionRequest,
  QuestionResponse,
  SelectedModel,
  UndoRequest,
  UndoResult,
} from "../lib/types";
import { useUi } from "./ui";

export type Role = "main" | "widget";

export type Phase =
  | { status: "booting"; step: string }
  | { status: "ready" }
  /** The screen is locked. The agent may be working behind it. */
  | { status: "locked"; lock: LockState }
  | { status: "failed"; error: string };

/** Where the agent works right now. */
export interface OpenPlace {
  path: string;
  /** Anywhere on the computer. The path is the home folder then. */
  whole: boolean;
  /** The other folders of the project, or the drives. */
  roots: string[];
}

interface Store {
  phase: Phase;
  daemon: DaemonInfo | null;
  workspaceId: string;
  place: OpenPlace;
  /** Opens another folder. An agent at work in this one goes on. */
  openPlace: (path: string, whole?: boolean, roots?: string[]) => void;
  /** Sets the other folders of the project. */
  setRoots: (roots: string[]) => void;
  config: IskroConfig | null;
  /** Null until the core has told. */
  orchestrator: Orchestrator | null;
  /** Null until the core has told. */
  strata: Strata | null;
  agent: AgentInfo | null;
  activeModel: string;
  streamConnected: boolean;
  chat: ChatState;
  sessionId: string;
  /** Bumped when the core reports MCP or skill changes. */
  mcpTick: number;
  skillsTick: number;
  retry: () => void;
  /** Starts the core again, when forced also one that works. */
  restartCore: (force: boolean) => void;
  /** Whether a passcode is set. */
  passcode: boolean;
  /** Locks the screen, which needs a passcode. */
  lockScreen: () => Promise<void>;
  /** Throws an ApiError when the passcode is refused. */
  unlock: (passcode: string) => Promise<void>;
  /** An empty next one turns the passcode off. Returns the folders left out. */
  changePasscode: (current: string, next: string) => Promise<string[]>;
  refreshConfig: () => Promise<void>;
  selectSession: (id: string) => void;
  createSession: (title?: string) => Promise<string>;
  deleteSession: (id: string) => Promise<void>;
  /**
   * Sends a prompt to the selected session, creating one if needed. When it
   * is not accepted, failedIn names the session to restore the draft to.
   */
  send: (text: string, title?: string, attachments?: Attachment[]) => Promise<{ failedIn: string | null }>;
  /** Runs a command of the person in the folder and keeps it in the chat. */
  shell: (command: string) => Promise<boolean>;
  renameSession: (id: string, title: string) => Promise<void>;
  /** Replaces the older part of the chat with a summary, or brings it back. */
  compact: (undo?: boolean) => Promise<void>;
  /** Takes back what was done since a message. Null when that failed. */
  undo: (request: UndoRequest) => Promise<UndoResult | null>;
  /** Stops what Vatra does and has it read the waiting messages now. */
  interrupt: () => Promise<void>;
  cancel: () => Promise<string[]>;
  unqueue: () => Promise<string[]>;
  resolvePermission: (
    request: PermissionRequest,
    action: "allow" | "allow_session" | "deny",
  ) => Promise<void>;
  answerQuestion: (request: QuestionRequest, responses: QuestionResponse[]) => Promise<void>;
  dismissQuestion: (request: QuestionRequest) => Promise<void>;
  setModel: (model: SelectedModel) => Promise<void>;
  /** Changes how hard the selected model thinks. */
  setEffort: (patch: Partial<SelectedModel>) => Promise<void>;
  /** False when it was refused. */
  setWorkMode: (mode: WorkMode) => Promise<boolean>;
  applyProviderChange: () => Promise<void>;
  /** Changes a preference the agent itself follows. */
  setOption: (key: OptionKey, value: OptionValue) => Promise<void>;
  /** Gives the subagents a model of their own, which turns the orchestrator on. */
  setWorker: (model: SelectedModel) => Promise<void>;
  /** Gives a Strata level a model of its own. Null takes it away. */
  setLevelModel: (level: StrataLevel, model: SelectedModel | null) => Promise<void>;
}

const StoreContext = createContext<Store | null>(null);

export function useIskro(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useIskro outside IskroProvider");
  return ctx;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BOOT_ATTEMPTS = 60;
const sessionKey = (role: Role) =>
  role === "widget" ? "widgetSessionByProject" : "sessionByProject";

export const IskroProvider: React.FC<{ role: Role; children: React.ReactNode }> = ({
  role,
  children,
}) => {
  const { notify } = useUi();
  const [phase, setPhase] = useState<Phase>({ status: "booting", step: tr("Starting the core", "Запускаю ядро") });
  const [daemon, setDaemon] = useState<DaemonInfo | null>(null);
  const [workspaceId, setWorkspaceId] = useState("");
  const [place, setPlace] = useState<OpenPlace>({ path: "", whole: false, roots: [] });
  /** Workspaces the user left while the agent worked there. */
  const [away, setAway] = useState<string[]>([]);
  const { awake, awakeScreen, icon, quitOnClose, ui } = useSettings();
  const [config, setConfig] = useState<IskroConfig | null>(null);
  const [defaultAgent, setAgent] = useState<AgentInfo | null>(null);
  const [orchestrator, setOrchestrator] = useState<Orchestrator | null>(null);
  const [strata, setStrata] = useState<Strata | null>(null);
  const [chatAgent, setChatAgent] = useState<ChatAgent | null>(null);
  const [storedModel] = useState(() => loadState().activeModel);
  const [chat, dispatch] = useReducer(chatReducer, initialChatState);
  const [sessionId, setSessionId] = useState("");
  const [streamConnected, setStreamConnected] = useState(false);
  const [mcpTick, setMcpTick] = useState(0);
  const [skillsTick, setSkillsTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [passcode, setPasscode] = useState(false);
  /** Bumped when events may have been missed. */
  const [syncTick, setSyncTick] = useState(0);

  const projectRef = useRef("");
  const placeRef = useRef(place);
  placeRef.current = place;
  /** Folder of each workspace opened so far, to name it in a notice. */
  const opened = useRef(new Map<string, string>());
  /** Chats that were told of further folders. */
  const told = useRef(new Set<string>());
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  /** The agent on the model of the open chat. */
  const agent = useMemo(
    () =>
      defaultAgent && chatAgent?.model_cfg?.model
        ? { ...defaultAgent, model: chatAgent.model, model_cfg: chatAgent.model_cfg }
        : defaultAgent,
    [defaultAgent, chatAgent],
  );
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

  /** Reads what the open chat runs on, which may not be the default. */
  const readChat = useCallback(async (wid: string, unless?: () => boolean) => {
    const sid = sessionRef.current;
    const [own, levels] = await Promise.all([
      sid ? api.getAgentSession(wid, sid).catch(() => null) : null,
      api.strata(wid, sid),
    ]);
    // Another chat was opened meanwhile, and is read on its own.
    if (unless?.() || sessionRef.current !== sid) return;
    setChatAgent(own);
    setStrata(levels);
  }, []);

  /** Reads the settings with all that depends on them. */
  const readConfig = useCallback(async (wid: string, unless?: () => boolean) => {
    const [cfg, info, split] = await Promise.all([
      api.getConfig(wid),
      api.getAgent(wid),
      api.orchestrator(wid),
      readChat(wid, unless),
    ]);
    if (unless?.()) return;
    setConfig(cfg);
    setAgent(info);
    setOrchestrator(split);
  }, [readChat]);

  const refreshConfig = useCallback(async () => {
    if (!workspaceId) return;
    try {
      await readConfig(workspaceId);
    } catch (e) {
      report(tr("Could not read the configuration", "Не вдалося прочитати налаштування"), e);
    }
  }, [workspaceId, readConfig, report]);

  const refreshSessions = useCallback(
    async (wid: string) => {
      const sessions = (await api.listSessions(wid)) ?? [];
      dispatch({ type: "sessions", sessions });
      return sessions;
    },
    [],
  );

  /** Drops all that is on screen and starts over, which finds the lock. */
  const restart = useCallback(() => {
    dispatch({ type: "reset" });
    sessionRef.current = "";
    setSessionId("");
    setConfig(null);
    setAgent(null);
    setOrchestrator(null);
    setStrata(null);
    setChatAgent(null);
    setWorkspaceId("");
    setStreamConnected(false);
    setAttempt((n) => n + 1);
  }, []);

  const openPlace = useCallback(
    (path: string, whole = false, roots?: string[]) => {
      if (busySessionIds(chatRef.current).length > 0) {
        const left = [...opened.current].find(([, p]) => p === projectRef.current)?.[0];
        if (left) setAway((list) => [...new Set([...list, left])]);
      }
      updateState((s) => ({
        place: { path, whole },
        ...(roots ? { rootsByProject: { ...s.rootsByProject, [path]: joinRoots(path, [], roots) } } : {}),
      }));
      restart();
    },
    [restart],
  );

  const setRoots = useCallback((roots: string[]) => {
    const { path } = placeRef.current;
    const next = joinRoots(path, [], roots);
    setPlace((p) => ({ ...p, roots: next }));
    updateState((s) => ({ rootsByProject: { ...s.rootsByProject, [path]: next } }));
  }, []);

  // The widget works in the folder of the main window.
  useEffect(() => {
    if (role !== "widget") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !placeRef.current.path) return;
      const { place: next, rootsByProject } = loadState();
      if (!next) return;
      const now = placeRef.current;
      if (next.path !== now.path || next.whole !== now.whole) restart();
      else if (!now.whole) setPlace((p) => ({ ...p, roots: rootsByProject[p.path] ?? [] }));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [role, restart]);

  // News of folders the user went away from.
  useEffect(() => {
    if (role !== "main") return;
    const news = bridge.subscribe<{ workspace_id: string; news: string }>("iskro-away", (n) => {
      const name = baseName(opened.current.get(n.workspace_id) ?? "");
      signal(n.news === "waiting" ? "needs" : "done");
      if (n.news === "waiting") {
        notify("info", tr(`Vatra is waiting for you in ${name}.`, `Ватра чекає на вас у ${name}.`));
      } else {
        setAway((list) => list.filter((id) => id !== n.workspace_id));
        notify("success", tr(`Vatra is done in ${name}.`, `Ватра закінчила у ${name}.`));
      }
    });
    return news.dispose;
  }, [role, notify]);

  const passcodeChanged = useCallback((on: boolean) => {
    setPasscode(on);
    keepDraftsPrivate(on);
  }, []);

  // Boot: wait for the core, open the workspace, listen, then stream.
  useEffect(() => {
    let cancelled = false;
    const subscriptions: { dispose: () => void }[] = [];

    const boot = async () => {
      // The lock stays up until the core says otherwise.
      setPhase((p) =>
        p.status === "locked" ? p : { status: "booting", step: tr("Starting the core", "Запускаю ядро") },
      );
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

      const lock = await api.getLock();
      if (cancelled) return;
      passcodeChanged(lock.enabled);
      if (lock.locked) {
        setPhase({ status: "locked", lock });
        return;
      }

      setPhase({ status: "booting", step: tr("Opening the project", "Відкриваю проєкт") });
      const wanted = loadState().place;
      let at = wanted ?? { path: info.cwd, whole: false };
      let workspace: { id: string };
      try {
        workspace = await api.openWorkspace(at.path, info.client_id);
      } catch (e) {
        if (cancelled || !wanted) throw e;
        // The folder was moved or deleted, or sits on a drive that is away.
        const why = /cannot find|no such file|not ready/i.test(errorMessage(e))
          ? tr("There is no such folder now.", "Такої теки зараз немає.")
          : errorMessage(e);
        notify("error", `${tr("Could not open", "Не вдалося відкрити")} ${wanted.path}. ${why}`);
        const { path, whole } = placeRef.current;
        const back = path !== "" && path !== wanted.path;
        at = back ? { path, whole } : { path: info.cwd, whole: false };
        workspace = await api.openWorkspace(at.path, info.client_id);
        if (role === "main") updateState(() => ({ place: back ? at : null }));
      }
      const { id } = workspace;
      const roots = at.whole
        ? (await bridge.wholeComputer()).roots
        : (loadState().rootsByProject[at.path] ?? []);
      if (cancelled) return;
      projectRef.current = at.path;
      opened.current.set(id, at.path);
      setAway((list) => list.filter((w) => w !== id));
      setPlace({ ...at, roots });

      // An answer comes in many small updates, each with the whole message.
      // Only the last one of a moment is drawn.
      const late = new Map<string, AppEvent>();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        for (const event of late.values()) dispatch({ type: "event", event });
        late.clear();
      };
      subscriptions.push({ dispose: () => clearTimeout(timer) });

      const events = bridge.subscribe<unknown>("iskro-event", (raw) => {
        const event = parseEvent(raw);
        if (!event) return;
        if (event.kind === "message" && event.change === "updated") {
          late.set(event.message.id, event);
          timer ??= setTimeout(flush, 40);
          return;
        }
        flush();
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
            void readConfig(id).then(
              () => {
                setMcpTick((n) => n + 1);
                setSkillsTick((n) => n + 1);
              },
              (e) => report(tr("Could not reload the configuration", "Не вдалося оновити налаштування"), e),
            );
            break;
          case "agent_error":
            // A run's error is shown in its chat, or below when it ends.
            if (event.sessionId) break;
            notify("error", event.message || tr("Vatra reported an error.", "Ватра повідомила про помилку."));
            break;
          default:
            dispatch({ type: "event", event });
            if (role === "main" && (event.kind === "permission" || event.kind === "question")) signal("needs");
            if (event.kind === "run_complete") {
              if (event.error && !event.cancelled && event.sessionId !== sessionRef.current) {
                notify("error", errorMessage(event.error));
              }
              // A helper's end is news for Vatra, not for the person.
              const own = chatRef.current.sessions.some((s) => s.id === event.sessionId);
              const goesOn = (chatRef.current.queued[event.sessionId] ?? []).length > 0;
              if (role === "main" && own && !event.cancelled && !goesOn) signal("done");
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
      let connectedBefore = false;
      const status = bridge.subscribe<{ connected: boolean }>("iskro-stream", (s) => {
        setStreamConnected(s.connected);
        if (s.connected) {
          if (connectedBefore) setSyncTick((n) => n + 1);
          connectedBefore = true;
        }
      });
      subscriptions.push(events, status);
      await Promise.all([events.ready, status.ready]);
      if (cancelled) return;
      await bridge.startSseStream(id);

      // Fails without a configured provider, which the UI handles.
      await api.initAgent(id).catch(() => undefined);
      const [sessions] = await Promise.all([refreshSessions(id), readConfig(id, () => cancelled)]);
      if (cancelled) return;
      const remembered = loadState()[sessionKey(role)][at.path];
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
      // Locked while it was opening: whenLocked has started it over.
      if (!cancelled) setPhase({ status: "failed", error: errorMessage(e) });
    });
    return () => {
      cancelled = true;
      subscriptions.forEach((s) => s.dispose());
    };
  }, [attempt, role, notify, report, refreshSessions, selectSession, passcodeChanged]);

  // Either window, or a refused request, can find the screen locked. The core
  // also ends the event stream then.
  useEffect(() => {
    if (phase.status !== "ready" && phase.status !== "booting") return;
    let over = false;
    whenLocked(() => {
      if (over) return;
      over = true;
      restart();
    });
    const stream = bridge.subscribe<{ connected: boolean }>("iskro-stream", (s) => {
      if (!s.connected) {
        void api.getLock().then((l) => {
          if (l.locked && !over) {
            over = true;
            restart();
          }
        }, () => undefined);
      }
    });
    return () => {
      over = true;
      whenLocked(() => undefined);
      stream.dispose();
    };
  }, [phase.status, restart]);

  // Behind the lock: whether the agent works, and whether it was unlocked
  // from the other window.
  const isLocked = phase.status === "locked";
  useEffect(() => {
    if (!isLocked) return;
    const timer = setInterval(() => {
      void api.getLock().then((lock) => {
        if (lock.locked) setPhase((p) => (p.status === "locked" ? { status: "locked", lock } : p));
        else restart();
      }, () => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [isLocked, restart]);

  const lockScreen = useCallback(async () => {
    try {
      setPhase({ status: "locked", lock: await api.lock() });
      restart();
    } catch (e) {
      report(tr("Could not lock the screen", "Не вдалося заблокувати екран"), e);
    }
  }, [restart, report]);

  const unlock = useCallback(
    async (code: string) => {
      const { sealed } = phase.status === "locked" ? phase.lock : { sealed: false };
      await api.unlock(code);
      // The core starts for real now, at the same address.
      for (let i = 0; sealed && i < BOOT_ATTEMPTS; i++) {
        const lock = await api.getLock().catch(() => null);
        if (lock && !lock.sealed) break;
        await sleep(250);
      }
      restart();
    },
    [phase, restart],
  );

  const changePasscode = useCallback(
    async (currentCode: string, next: string) => {
      const { skipped } = await api.setPasscode(currentCode, next);
      passcodeChanged(Boolean(next));
      return skipped;
    },
    [passcodeChanged],
  );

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
    api.queuedPrompts(workspaceId, sessionId).then(
      (prompts) => dispatch({ type: "event", event: { kind: "queue", sessionId, prompts: prompts ?? [] } }),
      () => undefined,
    );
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

  useEffect(() => {
    if (!workspaceId) return;
    void readChat(workspaceId).catch((e) => report(tr("Could not read the chat's model", "Не вдалося дізнатися модель чату"), e));
  }, [workspaceId, sessionId, readChat, report]);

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

  // The computer stays awake for the agent, also behind the lock.
  const working = phase.status === "locked" ? phase.lock.busy : busyKey !== "" || away.length > 0;
  const stayAwake = awake === "always" || (awake === "working" && working);
  useEffect(() => {
    if (role === "main") void bridge.keepAwake(stayAwake, stayAwake && awakeScreen).catch(() => undefined);
  }, [role, stayAwake, awakeScreen]);
  useEffect(() => {
    if (role === "main") void bridge.quitOnClose(quitOnClose).catch(() => undefined);
  }, [role, quitOnClose]);
  useEffect(() => {
    if (role === "main") void bridge.setAppIcon(icon).catch(() => undefined);
  }, [role, icon]);

  useEffect(() => {
    if (role === "main") void bridge.setLanguage(ui === "uk").catch(() => undefined);
  }, [role, ui]);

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
      const wasOpen = sessionRef.current === id;
      if (wasOpen) selectSession(chatRef.current.sessions.find((s) => s.id !== id)?.id ?? "");
      dispatch({ type: "session_removed", sessionId: id });
      try {
        await api.deleteSession(workspaceId, id);
      } catch (e) {
        dispatch({ type: "session_kept", sessionId: id });
        report(tr("Could not delete the session", "Не вдалося видалити чат"), e);
        await refreshSessions(workspaceId).catch(() => undefined);
        if (wasOpen) selectSession(id);
        return;
      }
      updateState((s) => {
        const drafts = { ...s.drafts };
        delete drafts[id];
        return { drafts };
      });
    },
    [workspaceId, selectSession, refreshSessions, report],
  );

  // While Vatra works, the core keeps the message until the answer ends.
  const send = useCallback(
    async (text: string, title?: string, attachments: Attachment[] = []) => {
      const refused = { failedIn: sessionRef.current };
      if (!workspaceId || (!text.trim() && attachments.length === 0) || sendingRef.current) return refused;
      sendingRef.current = true;
      try {
        const sid =
          sessionRef.current ||
          (await createSession(title ?? (text.trim().split("\n")[0].slice(0, 48) || attachments[0].file_name)));
        if (!sid) return refused;
        // At work Vatra reads it between two steps, as part of the same run.
        const joins = isBusy(chatRef.current, sid);
        const runId = joins ? "" : crypto.randomUUID();
        if (runId) dispatch({ type: "run_started", sessionId: sid, runId });
        try {
          const { path, whole, roots } = placeRef.current;
          if (whole || roots.length > 0 || told.current.has(sid)) {
            await api.setSessionContext(workspaceId, sid, roots, describePlace(path, whole, roots));
            told.current.add(sid);
          }
          await api.sendPrompt(workspaceId, sid, text.trim(), runId, attachments);
          if (joins) {
            // The run may have ended meanwhile, and this one started alone.
            setTimeout(() => {
              void api.getAgentSession(workspaceId, sid).then(
                (s) => s.is_busy && dispatch({ type: "busy_checked", sessionId: sid, busy: true }),
                () => undefined,
              );
            }, 400);
          }
          return { failedIn: null };
        } catch (e) {
          if (runId) dispatch({ type: "run_failed", sessionId: sid, runId });
          report(tr("The prompt was not sent", "Повідомлення не надіслано"), e);
          // The core turned down the first prompt, for want of a model say,
          // so the chat made for it would only stay behind empty.
          if (!refused.failedIn && e instanceof ApiError && e.status >= 400 && e.status < 500) {
            await deleteSession(sid);
            selectSession("");
            return refused;
          }
          return { failedIn: sid };
        }
      } finally {
        sendingRef.current = false;
      }
    },
    [workspaceId, createSession, deleteSession, selectSession, report],
  );

  const shell = useCallback(
    async (command: string) => {
      if (!workspaceId || !command) return false;
      const sid = sessionRef.current || (await createSession(`$ ${command.slice(0, 46)}`));
      if (!sid) return false;
      const runId = crypto.randomUUID();
      const first = !chatRef.current.messages[sid]?.length;
      dispatch({ type: "run_started", sessionId: sid, runId });
      try {
        await api.shell(workspaceId, sid, command, runId, first);
        return true;
      } catch (e) {
        report(tr("The command did not run", "Не вдалося виконати команду"), e);
        return false;
      } finally {
        dispatch({ type: "run_failed", sessionId: sid, runId });
      }
    },
    [workspaceId, createSession, report],
  );

  const renameSession = useCallback(
    async (id: string, title: string) => {
      try {
        const session = await api.renameSession(workspaceId, id, title);
        dispatch({ type: "event", event: { kind: "session", change: "updated", session } });
      } catch (e) {
        report(tr("Could not rename the chat", "Не вдалося перейменувати чат"), e);
      }
    },
    [workspaceId, report],
  );

  const compact = useCallback(
    async (undo = false) => {
      const sid = sessionRef.current;
      if (!workspaceId || !sid) return;
      const runId = crypto.randomUUID();
      dispatch({ type: "run_started", sessionId: sid, runId });
      try {
        if (undo) await api.uncompact(workspaceId, sid);
        else await api.compact(workspaceId, sid);
        await refreshSessions(workspaceId);
        setSyncTick((n) => n + 1);
      } catch (e) {
        report(undo ? tr("Could not bring the chat back", "Не вдалося повернути повний чат") : tr("Could not compact the chat", "Не вдалося стиснути чат"), e);
      } finally {
        dispatch({ type: "run_failed", sessionId: sid, runId });
      }
    },
    [workspaceId, refreshSessions, report],
  );

  const undo = useCallback(
    async (request: UndoRequest) => {
      const sid = sessionRef.current;
      if (!workspaceId || !sid) return null;
      try {
        const result = await api.undo(workspaceId, sid, request);
        await refreshSessions(workspaceId);
        setSyncTick((n) => n + 1);
        return result;
      } catch (e) {
        report(tr("Could not roll back", "Не вдалося відкотити"), e);
        return null;
      }
    },
    [workspaceId, refreshSessions, report],
  );

  const interrupt = useCallback(async () => {
    const sid = sessionRef.current;
    if (!workspaceId || !sid) return;
    try {
      await api.interrupt(workspaceId, sid);
    } catch (e) {
      report(tr("Could not stop the run", "Не вдалося зупинити роботу"), e);
    }
  }, [workspaceId, report]);

  /** Stops the run and returns the messages that were waiting for it. */
  const cancel = useCallback(async () => {
    const sid = sessionRef.current;
    if (!workspaceId || !sid) return [];
    const waiting = chatRef.current.queued[sid] ?? [];
    try {
      await api.cancel(workspaceId, sid);
      return waiting;
    } catch (e) {
      report(tr("Could not stop the run", "Не вдалося зупинити роботу"), e);
      return [];
    }
  }, [workspaceId, report]);

  /** Takes the waiting messages back. */
  const unqueue = useCallback(async () => {
    const sid = sessionRef.current;
    const waiting = chatRef.current.queued[sid] ?? [];
    if (!workspaceId || !waiting.length) return [];
    try {
      await api.clearQueue(workspaceId, sid);
      return waiting;
    } catch (e) {
      report(tr("Could not take the messages back", "Не вдалося повернути повідомлення"), e);
      return [];
    }
  }, [workspaceId, report]);

  const resolvePermission = useCallback(
    async (request: PermissionRequest, action: "allow" | "allow_session" | "deny") => {
      if (!workspaceId) return;
      try {
        await api.resolvePermission(workspaceId, request, action);
        dispatch({ type: "permission_done", id: request.id });
      } catch (e) {
        report(tr("The permission answer was not delivered", "Не вдалося надіслати відповідь на запит дозволу"), e);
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
        report(tr("The answer was not delivered", "Не вдалося надіслати відповідь"), e);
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
        report(tr("Could not dismiss the question", "Не вдалося пропустити запитання"), e);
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

  /** Moves the open chat to a model and makes it the one of new chats. */
  const pickModel = useCallback(
    async (model: SelectedModel) => {
      const sid = sessionRef.current;
      const ready = agent?.is_ready;
      // First the chat: a model that can't run is refused here, and nothing
      // has changed. Before the first provider there is no agent to ask.
      if (sid && ready) await api.setSessionModel(workspaceId, sid, model);
      await api.setModel(workspaceId, model);
      await applyProviderChange();
      if (sid && !ready) {
        await api.setSessionModel(workspaceId, sid, model);
        await refreshConfig();
      }
    },
    [workspaceId, agent?.is_ready, applyProviderChange, refreshConfig],
  );

  const setModel = useCallback(
    async (model: SelectedModel) => {
      if (!workspaceId) return;
      try {
        await pickModel(model);
        const name = modelName(config, model.provider, model.model);
        // A level with a model of its own goes on with that one.
        const level = strataNow(strata)?.model;
        const answers = !level || (level.provider === agent?.model_cfg?.provider && level.model === agent?.model_cfg?.model);
        notify(
          "success",
          answers && isBusy(chatRef.current, sessionRef.current)
            ? tr(`${name} takes over after the current step`, `${name} підхопить роботу після поточного кроку`)
            : `${tr("Model", "Модель")}: ${name}`,
        );
      } catch (e) {
        report(tr("Could not switch the model", "Не вдалося змінити модель"), e);
      }
    },
    [workspaceId, config, agent, strata, pickModel, notify, report],
  );

  const setOption = useCallback(
    async (key: OptionKey, value: OptionValue) => {
      if (!workspaceId) return;
      try {
        await api.setOption(workspaceId, key, value);
        // The option is for the next start; this is for now.
        if (key === "default_mode") await api.setMode(workspaceId, value as PermissionMode);
      } catch (e) {
        report(tr("Could not save the setting", "Не вдалося зберегти налаштування"), e);
      }
      await refreshConfig();
    },
    [workspaceId, refreshConfig, report],
  );

  const setWorker = useCallback(
    async (model: SelectedModel) => {
      if (!workspaceId) return;
      try {
        await api.setModel(workspaceId, model, "worker");
      } catch (e) {
        report(tr("Could not switch the worker model", "Не вдалося змінити модель-виконавця"), e);
        return;
      }
      await setOption("orchestrator", true);
    },
    [workspaceId, setOption, report],
  );

  const setLevelModel = useCallback(
    async (level: StrataLevel, model: SelectedModel | null) => {
      if (!workspaceId) return;
      try {
        await (model ? api.setModel(workspaceId, model, level) : api.resetModel(workspaceId, level));
      } catch (e) {
        report(tr("Could not change the model of the level", "Не вдалося змінити модель рівня"), e);
      }
      await refreshConfig();
    },
    [workspaceId, refreshConfig, report],
  );

  const selected = agent?.model_cfg?.model ? agent.model_cfg : config?.models?.large;
  const setEffort = useCallback(
    async (patch: Partial<SelectedModel>) => {
      if (!workspaceId || !selected) return;
      try {
        await pickModel({ ...selected, ...patch });
      } catch (e) {
        report(tr("Could not change the reasoning effort", "Не вдалося змінити глибину міркувань"), e);
      }
    },
    [workspaceId, selected, pickModel, report],
  );

  const planning = agent?.main_agent === "plan";
  const setWorkMode = useCallback(
    async (mode: WorkMode) => {
      if (!workspaceId) return false;
      try {
        if (planning !== (mode === "plan")) {
          await api.setMainAgent(workspaceId, mode === "plan" ? "plan" : "coder");
          await api.updateAgent(workspaceId);
        }
      } catch (e) {
        report(tr("Could not switch the mode", "Не вдалося змінити режим"), e);
        return false;
      }
      if (mode === "plan" || mode === config?.options?.default_mode) await refreshConfig();
      else await setOption("default_mode", mode);
      return true;
    },
    [workspaceId, planning, config, refreshConfig, setOption, report],
  );

  const activeModel = selected?.model
    ? `${selected.provider}/${selected.model}`
    : config
      ? ""
      : storedModel;

  useEffect(() => {
    if (config) updateState(() => ({ activeModel }));
  }, [config, activeModel]);

  const restartCore = useCallback((force: boolean) => {
    setPhase({ status: "booting", step: tr("Restarting the core", "Перезапускаю ядро") });
    setWorkspaceId("");
    void bridge
      .restartCore(force)
      .then(() => setAttempt((n) => n + 1))
      .catch((e) => setPhase({ status: "failed", error: errorMessage(e) }));
  }, []);

  const retry = useCallback(() => restartCore(false), [restartCore]);

  const value = useMemo<Store>(
    () => ({
      phase,
      restartCore,
      daemon,
      workspaceId,
      place,
      openPlace,
      setRoots,
      config,
      agent,
      activeModel,
      streamConnected,
      chat,
      sessionId,
      mcpTick,
      skillsTick,
      retry,
      passcode,
      lockScreen,
      unlock,
      changePasscode,
      refreshConfig,
      selectSession,
      createSession,
      deleteSession,
      send,
      shell,
      renameSession,
      compact,
      undo,
      interrupt,
      cancel,
      unqueue,
      resolvePermission,
      answerQuestion,
      dismissQuestion,
      setModel,
      setEffort,
      setWorkMode,
      applyProviderChange,
      setOption,
      setWorker,
      setLevelModel,
      orchestrator,
      strata,
    }),
    [
      phase, daemon, workspaceId, place, openPlace, setRoots, config, agent, activeModel, streamConnected, chat, sessionId,
      mcpTick, skillsTick, retry, passcode, lockScreen, unlock, changePasscode, refreshConfig, selectSession, createSession, deleteSession,
      send, shell, renameSession, compact, undo, interrupt, cancel, unqueue, restartCore, resolvePermission, answerQuestion, dismissQuestion, setModel,
      setEffort, setWorkMode,
      applyProviderChange, setOption, setWorker, setLevelModel, orchestrator, strata,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};
