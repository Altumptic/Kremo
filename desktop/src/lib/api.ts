// Typed endpoints of the Go core. Every call throws ApiError on failure.
import { daysIn } from "./activity";
import { rawRequest } from "./bridge";
import type {
  ChatAgent,
  ActivityReport,
  AgentInfo,
  Attachment,
  McpConfig,
  McpOffer,
  CatalogProvider,
  ChatUsage,
  CustomCommand,
  Orchestrator,
  McpPrompt,
  FileContent,
  GitChanges,
  GitDiff,
  IskroConfig,
  LocalServer,
  LockState,
  McpTestResult,
  Message,
  ModelInfo,
  PermissionMode,
  PermissionRequest,
  Permissions,
  PingResult,
  Project,
  QuestionResponse,
  MemoryNotes,
  OptionKey,
  OptionValue,
  SelectedModel,
  Session,
  Strata,
  StrataLevel,
  SkillInfo,
  OwnAgent,
  TerminalInfo,
  TerminalScreen,
  McpState,
  McpTransport,
  UndoPreview,
  UndoRequest,
  UndoResult,
} from "./types";
import { errorMessage } from "./errors";
import { tr } from "./i18n";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The screen is locked: the core tells nothing until it gets the passcode. */
export const LOCKED = 423;

let onLocked: () => void = () => undefined;
/** Sets what to do when the core turns out to be locked. */
export const whenLocked = (fn: () => void) => {
  onLocked = fn;
};

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let resp;
  try {
    resp = await rawRequest<T>(method, path, body);
  } catch (e) {
    throw new ApiError(errorMessage(e), 0);
  }
  if (!resp.ok) {
    if (resp.status === LOCKED) onLocked();
    const data = resp.data as unknown;
    const msg =
      data && typeof data === "object" && "message" in data
        ? String((data as { message: unknown }).message)
        : typeof data === "string" && data
          ? data
          : `${tr("Request failed", "Не вдалося виконати запит")} (HTTP ${resp.status})`;
    throw new ApiError(msg, resp.status);
  }
  return resp.data;
}

const seg = encodeURIComponent;
/** Another folder of the project, as a further query parameter. */
const inDir = (dir: string) => (dir ? `&dir=${seg(dir)}` : "");
const ws = (wid: string) => `/v1/workspaces/${seg(wid)}`;
/** config.ScopeGlobal; the server decodes scopes as integers. */
const SCOPE_GLOBAL = 0;

export const api = {
  getLock: () => call<LockState>("GET", "/v1/lock"),
  lock: () => call<LockState>("POST", "/v1/lock"),
  unlock: (passcode: string) => call<LockState>("POST", "/v1/unlock", { passcode }),
  /** An empty next one turns the passcode off. */
  setPasscode: (current: string, next: string) =>
    call<{ skipped: string[] }>("POST", "/v1/passcode", { current, next }),

  gitChanges: (w: string, dir: string) =>
    call<GitChanges>("GET", `${ws(w)}/git/changes${dir ? `?dir=${seg(dir)}` : ""}`),
  gitDiff: (w: string, dir: string, path: string) =>
    call<GitDiff>("GET", `${ws(w)}/git/diff?path=${seg(path)}${inDir(dir)}`),
  /** What Vatra changed in a chat, with or without Git. */
  sessionChanges: (w: string, sid: string) => call<GitChanges>("GET", `${ws(w)}/sessions/${seg(sid)}/changes`),
  sessionDiff: (w: string, sid: string, path: string) =>
    call<GitDiff>("GET", `${ws(w)}/sessions/${seg(sid)}/changes/diff?path=${seg(path)}`),
  findFiles: (w: string, dir: string, query: string) =>
    call<string[] | null>("GET", `${ws(w)}/files?limit=200&query=${seg(query)}${inDir(dir)}`),
  /** What is right inside a folder, folders first. Their paths end in "/". */
  listFolder: (w: string, dir: string, folder: string) =>
    call<string[] | null>("GET", `${ws(w)}/files?limit=2000&folder=${seg(folder)}${inDir(dir)}`),
  readFile: (w: string, dir: string, path: string) =>
    call<FileContent>("GET", `${ws(w)}/files/content?path=${seg(path)}${inDir(dir)}`),

  listTerminals: (w: string) => call<TerminalInfo[] | null>("GET", `${ws(w)}/terminals`),
  /** A shell of the user, which Vatra does not see and no chat keeps. */
  openTerminal: (w: string, cols: number, rows: number) =>
    call<TerminalInfo>("POST", `${ws(w)}/terminals`, { session_id: "", private: true, cols, rows }),
  /** Waits up to 20 seconds for a screen newer than after. */
  terminalScreen: (w: string, tid: string, after: number) =>
    call<TerminalScreen>(
      "GET",
      `${ws(w)}/terminals/${seg(tid)}/screen${after ? `?after=${after}&wait=20` : ""}`,
    ),
  terminalInput: (w: string, tid: string, input: { text?: string; keys?: string[]; paste?: boolean }) =>
    call<void>("POST", `${ws(w)}/terminals/${seg(tid)}/input`, input),
  resizeTerminal: (w: string, tid: string, cols: number, rows: number) =>
    call<void>("POST", `${ws(w)}/terminals/${seg(tid)}/resize`, { cols, rows }),
  controlTerminal: (w: string, tid: string, action: "agent" | "user" | "kill") =>
    call<void>("POST", `${ws(w)}/terminals/${seg(tid)}/control`, { action }),

  listProjects: () => call<Project[] | null>("GET", "/v1/projects"),
  openWorkspace: (path: string, clientId: string) =>
    call<{ id: string }>("POST", "/v1/workspaces", { path, client_id: clientId }),

  getConfig: (w: string) => call<IskroConfig>("GET", `${ws(w)}/config`),

  /** The core accepts only its own list of preference keys here. */
  setOption: (w: string, key: OptionKey, value: OptionValue) =>
    call<void>("POST", `${ws(w)}/config/set`, {
      scope: SCOPE_GLOBAL,
      key: `options.${key}`,
      value,
    }),

  getPermissions: (w: string) => call<Permissions>("GET", `${ws(w)}/iskro/permissions`),
  setPermissions: (w: string, allowed: Permissions) =>
    call<Permissions>("PUT", `${ws(w)}/iskro/permissions`, allowed),
  /** For the open folder, until Iskro is restarted. */
  setMode: (w: string, mode: PermissionMode) =>
    call<void>("POST", `${ws(w)}/permissions/mode`, { mode }),

  getAgent: (w: string) => call<AgentInfo>("GET", `${ws(w)}/agent`),
  initAgent: (w: string) =>
    call<void>("POST", `${ws(w)}/agent/init`, { interactive: false, ask_questions: true }),
  updateAgent: (w: string) => call<void>("POST", `${ws(w)}/agent/update`),
  /** The chat's model, or the one its subagents or a Strata level run on. */
  setModel: (w: string, model: SelectedModel, type: "large" | "worker" | StrataLevel = "large") =>
    call<void>("POST", `${ws(w)}/config/model`, {
      scope: SCOPE_GLOBAL,
      model_type: type,
      model,
    }),

  /** Gives a level the chat's model again, or the light one. */
  resetModel: (w: string, type: StrataLevel) =>
    call<void>("POST", `${ws(w)}/config/remove`, { scope: SCOPE_GLOBAL, key: `models.${type}` }),

  /** What the levels run on in a chat, or in a new one without its ID. */
  strata: (w: string, sid: string) => call<Strata>("GET", `${ws(w)}/strata${sid ? `?session_id=${seg(sid)}` : ""}`),
  orchestrator: (w: string) => call<Orchestrator>("GET", `${ws(w)}/orchestrator`),

  /** A calendar year, or the one that ends today when it is zero. */
  activity: (w: string, all: boolean, year: number) =>
    call<ActivityReport>(
      "GET",
      `${ws(w)}/activity?all=${all}${year ? `&days=${daysIn(year)}&until=${year}-12-31` : ""}`,
    ),
  chatUsage: (w: string, sid: string) => call<ChatUsage>("GET", `${ws(w)}/sessions/${seg(sid)}/usage`),

  /** Refused while an agent works anywhere in the folder. */
  setMainAgent: (w: string, agent: "coder" | "plan") =>
    call<void>("POST", `${ws(w)}/agent/main`, { agent_id: agent }),

  listCommands: (w: string) => call<CustomCommand[] | null>("GET", `${ws(w)}/commands`),
  mcpPrompts: (w: string) => call<McpPrompt[] | null>("GET", `${ws(w)}/mcp/prompts`),
  mcpPrompt: (w: string, prompt: McpPrompt, args: Record<string, string>) =>
    call<{ prompt: string }>("POST", `${ws(w)}/mcp/get-prompt`, { client_id: prompt.client_id, prompt_id: prompt.prompt_id, args }),
  /** What to ask for so that the project gets its AGENTS.md. */
  initPrompt: (w: string) => call<{ prompt: string }>("GET", `${ws(w)}/project/init-prompt`),
  projectInitialized: (w: string) => call<void>("POST", `${ws(w)}/project/init`),

  listSessions: (w: string) => call<Session[] | null>("GET", `${ws(w)}/sessions`),
  createSession: (w: string, title: string) =>
    call<Session>("POST", `${ws(w)}/sessions`, { title }),
  renameSession: (w: string, sid: string, title: string) =>
    call<Session>("PUT", `${ws(w)}/sessions/${seg(sid)}`, { title }),
  deleteSession: (w: string, sid: string) =>
    call<void>("DELETE", `${ws(w)}/sessions/${seg(sid)}`),
  listMessages: (w: string, sid: string) =>
    call<Message[] | null>("GET", `${ws(w)}/sessions/${seg(sid)}/messages`),
  /** Folders a chat may read besides its own, and what to tell the agent. */
  setSessionContext: (w: string, sid: string, roots: string[], systemPrompt: string) =>
    call<void>("PUT", `${ws(w)}/sessions/${seg(sid)}/context`, { roots, system_prompt: systemPrompt }),
  /** Without a run ID a busy agent reads the prompt after its current step. */
  sendPrompt: (w: string, sid: string, prompt: string, runId: string, attachments: Attachment[]) =>
    call<void>("POST", `${ws(w)}/agent`, { session_id: sid, prompt, ...(runId ? { run_id: runId } : {}), attachments }),
  /** Ends the running turn, and the waiting prompts run at once. */
  interrupt: (w: string, sid: string) =>
    call<void>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/interrupt`),
  memory: (w: string) => call<MemoryNotes>("GET", `${ws(w)}/memory`),
  forgetNote: (w: string, scope: keyof MemoryNotes, note: string) =>
    call<void>("POST", `${ws(w)}/memory/forget`, { scope, note }),
  queuedPrompts: (w: string, sid: string) =>
    call<string[] | null>("GET", `${ws(w)}/agent/sessions/${seg(sid)}/prompts/list`),
  clearQueue: (w: string, sid: string) =>
    call<void>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/prompts/clear`),
  getAgentSession: (w: string, sid: string) =>
    call<ChatAgent>("GET", `${ws(w)}/agent/sessions/${seg(sid)}`),
  /** Moves a chat to another model, in the middle of a task too. */
  setSessionModel: (w: string, sid: string, model: SelectedModel) =>
    call<void>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/model`, { model }),
  /** Lasts until the summary is written. */
  compact: (w: string, sid: string) =>
    call<void>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/summarize`),
  uncompact: (w: string, sid: string) =>
    call<void>("DELETE", `${ws(w)}/agent/sessions/${seg(sid)}/summarize`),
  /** Without a message: what the latest one did. */
  undoPreview: (w: string, sid: string, messageId = "") =>
    call<UndoPreview>("GET", `${ws(w)}/agent/sessions/${seg(sid)}/undo?message_id=${seg(messageId)}`),
  undo: (w: string, sid: string, request: UndoRequest) =>
    call<UndoResult>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/undo`, request),
  /** Runs a command of the person, and lasts as long as it does. */
  shell: (w: string, sid: string, command: string, runId: string, first: boolean) =>
    call<{ output: string; exit_code: number }>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/shell`, {
      command,
      run_id: runId,
      term_width: 120,
      is_first_message: first,
    }),
  cancel: (w: string, sid: string) =>
    call<void>("POST", `${ws(w)}/agent/sessions/${seg(sid)}/cancel`),

  resolvePermission: (
    w: string,
    permission: PermissionRequest,
    action: "allow" | "allow_session" | "deny",
  ) => call<{ resolved: boolean }>("POST", `${ws(w)}/permissions/grant`, { permission, action }),
  answerQuestion: (w: string, batchId: string, responses: QuestionResponse[]) =>
    call<{ resolved: boolean }>("POST", `${ws(w)}/questions/answer`, {
      batch_request_id: batchId,
      responses,
    }),
  cancelQuestion: (w: string, batchId: string) =>
    call<{ resolved: boolean }>("POST", `${ws(w)}/questions/cancel`, {
      batch_request_id: batchId,
    }),

  providerCatalog: (w: string) => call<CatalogProvider[] | null>("GET", `${ws(w)}/iskro/catalog`),
  localServers: (w: string) => call<LocalServer[] | null>("GET", `${ws(w)}/iskro/providers/local`),
  saveProvider: (
    w: string,
    provider: {
      id: string;
      name?: string;
      type?: string;
      /** Left out for a provider of the catalog. */
      base_url?: string;
      /** Empty keeps the stored one. */
      api_key: string;
      models?: ModelInfo[];
    },
  ) => call<void>("POST", `${ws(w)}/iskro/providers`, provider),
  deleteProvider: (w: string, id: string) =>
    call<void>("DELETE", `${ws(w)}/iskro/providers/${seg(id)}`),
  pingProvider: (w: string, body: { id: string; base_url: string; api_key: string; type: string }) =>
    call<PingResult>("POST", `${ws(w)}/iskro/providers/ping`, body),

  mcpStates: (w: string) => call<Record<string, McpState> | null>("GET", `${ws(w)}/mcp/states`),
  saveMcp: (
    w: string,
    server:
      | ({ name: string; type: McpTransport } & Pick<McpConfig, "command" | "args" | "url" | "env" | "headers">)
      | { name: string; server: McpOffer; values: Record<string, string> },
  ) => call<{ sign_in?: boolean }>("POST", `${ws(w)}/iskro/mcp`, server),
  featuredMcp: (w: string) => call<McpOffer[]>("GET", `${ws(w)}/iskro/mcp/featured`),
  searchMcp: (w: string, query: string, cursor = "") =>
    call<{ servers: McpOffer[]; next?: string }>("GET", `${ws(w)}/iskro/mcp/registry?query=${seg(query)}&cursor=${seg(cursor)}`),
  mcpIcon: (w: string, id: string) => call<{ data: string }>("GET", `${ws(w)}/iskro/mcp/icon?entry=${seg(id)}`),
  /** Lasts until the person has signed in, or given up. */
  signInMcp: (w: string, name: string) => call<void>("POST", `${ws(w)}/mcp/auth`, { name }),
  mcpSignInUrl: (w: string, name: string) =>
    call<{ auth_url?: string }>("GET", `${ws(w)}/mcp/auth-url?name=${seg(name)}`),
  deleteMcp: (w: string, name: string) => call<void>("DELETE", `${ws(w)}/iskro/mcp/${seg(name)}`),
  setMcpDisabled: (w: string, name: string, disabled: boolean) =>
    call<void>("POST", `${ws(w)}/mcp/config-disabled`, { name, disabled }),
  testMcp: (w: string, body: { type: McpTransport; command: string; url: string }) =>
    call<McpTestResult>("POST", `${ws(w)}/iskro/mcp/test`, body),
  reconnectMcp: (w: string, name: string) =>
    call<{ ok: boolean; tool_count?: number; error?: string }>(
      "POST",
      `${ws(w)}/iskro/mcp/reconnect`,
      { name },
    ),
  logs: (w: string, lines: number) =>
    call<{ lines: string[] | null }>("GET", `${ws(w)}/iskro/logs?lines=${lines}`),

  listSkills: (w: string) => call<SkillInfo[] | null>("GET", `${ws(w)}/skills`),
  sessionDisabledSkills: (w: string) => call<string[] | null>("GET", `${ws(w)}/skills/disabled`),
  setSkillDisabled: (w: string, name: string, disabled: boolean) =>
    call<void>("POST", `${ws(w)}/skills/config-disabled`, { name, disabled }),
  setSessionSkillDisabled: (w: string, name: string, disabled: boolean) =>
    call<void>("POST", `${ws(w)}/skills/disabled`, { name, disabled }),
  readSkill: (w: string, skillId: string) =>
    call<{ content: string }>("POST", `${ws(w)}/skills/read`, { skill_id: skillId }),
  saveSkill: (
    w: string,
    skill: { name: string; description: string; content: string; scope: "project" | "global" },
  ) => call<void>("POST", `${ws(w)}/iskro/skills`, skill),
  deleteSkill: (w: string, name: string) =>
    call<void>("DELETE", `${ws(w)}/iskro/skills/${seg(name)}`),
  saveCommand: (w: string, id: string, content: string) =>
    call<void>("POST", `${ws(w)}/iskro/commands`, { id, content }),
  deleteCommand: (w: string, id: string) =>
    call<void>("DELETE", `${ws(w)}/iskro/commands/${seg(id)}`),
  listAgents: (w: string) => call<OwnAgent[] | null>("GET", `${ws(w)}/iskro/agents`),
  saveAgent: (w: string, agent: OwnAgent) => call<void>("POST", `${ws(w)}/iskro/agents`, agent),
  deleteAgent: (w: string, name: string, scope: string) =>
    call<void>("DELETE", `${ws(w)}/iskro/agents/${seg(name)}?scope=${seg(scope)}`),
};
