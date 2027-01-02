// Wire types mirroring the Go core (internal/proto and internal/server).

export interface DaemonInfo {
  running: boolean;
  base_url: string;
  port: number;
  client_id: string;
  version: string;
  cwd: string;
  /** Why the core is not running, if the shell knows. */
  error: string | null;
  /** Whether the global Alt+Space shortcut could be registered. */
  shortcut_ok: boolean;
}

export interface ProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  data: T;
}

export interface Session {
  id: string;
  parent_session_id?: string;
  title: string;
  message_count?: number;
  created_at?: number;
  updated_at?: number;
  is_busy?: boolean;
  /** What the last request took, and the answer to it. */
  prompt_tokens?: number;
  completion_tokens?: number;
  /** Set once the older part of the chat is a summary. */
  summary_message_id?: string;
  cost?: number;
}

export type PartType =
  | "text"
  | "reasoning"
  | "tool_call"
  | "tool_result"
  | "finish"
  | "shell_command"
  | "sub_agent_report"
  | "binary"
  | "image_url";

export interface MessagePart {
  type: PartType | string;
  data?: Record<string, unknown>;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system" | "tool" | string;
  session_id: string;
  parts: MessagePart[] | null;
  model?: string;
  provider?: string;
  created_at?: number;
  updated_at?: number;
  /** Stands for the older part of a long chat. */
  is_summary_message?: boolean;
}

/** A file sent along with a message. */
export interface Attachment {
  file_path: string;
  file_name: string;
  mime_type: string;
  /** Base64. */
  content: string;
}

/** What taking back a message and all after it would do. */
export interface UndoPreview {
  message_id: string;
  prompt: string;
  files: UndoFile[];
  /** A summary stands for these messages already, so only files can go back. */
  compacted?: boolean;
}

export interface UndoFile {
  path: string;
  /** Vatra created it, so it will be deleted. */
  removed?: boolean;
  /** Somebody changed it after Vatra. */
  changed?: boolean;
  additions: number;
  removals: number;
}

export interface UndoRequest {
  message_id: string;
  files: boolean;
  chat: boolean;
  overwrite?: boolean;
}

export interface UndoResult {
  prompt?: string;
  restored: string[];
  kept: string[];
}

export interface PermissionRequest {
  id: string;
  session_id: string;
  tool_call_id: string;
  tool_name: string;
  description: string;
  action: string;
  params: unknown;
  path: string;
  danger?: string;
}

export interface QuestionChoice {
  id: string;
  label: string;
  description?: string;
}

export type QuestionType = "yes_no" | "single_choice" | "multi_choice" | "free_text";

export interface QuestionItem {
  id: string;
  type: QuestionType | string;
  label?: string;
  question: string;
  description?: string;
  choices?: QuestionChoice[];
}

export interface QuestionRequest {
  id: string;
  session_id: string;
  tool_call_id?: string;
  questions: QuestionItem[];
  confirm_title?: string;
  confirm_description?: string;
}

export interface QuestionResponse {
  request_id: string;
  selected_ids?: string[];
  fill_in_text?: string;
  yes?: boolean;
}

export interface ModelInfo {
  id: string;
  name?: string;
  context_window?: number;
  /** Dollars per million tokens. */
  pricing?: { input?: number; output?: number };
  reasoning?: {
    thinking?: "always" | "never" | "toggleable" | "";
    effort_levels?: { value: string; display: string }[] | null;
    default_effort_level?: string;
  };
  [key: string]: unknown;
}

export interface SelectedModel {
  provider: string;
  model: string;
  reasoning_effort?: string;
  think?: boolean;
}

export interface ProviderConfig {
  id?: string;
  name?: string;
  type?: string;
  base_url?: string;
  /** Always "[redacted]" when a key is stored. */
  api_key?: string;
  disable?: boolean;
  models?: ModelInfo[] | null;
  extra_headers?: Record<string, string>;
}

export type McpTransport = "stdio" | "http" | "sse";

export interface McpConfig {
  type?: McpTransport | string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  disabled?: boolean;
  oauth?: boolean;
}

/** A value a server of the catalog asks for. */
export interface McpInput {
  key: string;
  label: string;
  description?: string;
  default?: string;
  choices?: string[];
  secret?: boolean;
  required?: boolean;
}

/** A server of the catalog. */
export interface McpOffer {
  name: string;
  id?: string;
  title: string;
  description?: string;
  publisher?: string;
  website?: string;
  featured?: boolean;
  /** The registry has a picture for it, which the core fetches. */
  has_icon?: boolean;
  type: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  inputs?: McpInput[];
  sign_in?: boolean;
}

export interface McpState {
  name?: string;
  /** "disabled" | "starting" | "connected" | "error" | "needs auth" */
  state?: string;
  error?: string;
  tool_count?: number;
}

/** What the agent writes in; auto follows the person. */
export type AgentLanguage = "auto" | "en" | "uk";

export interface IskroConfig {
  providers?: Record<string, ProviderConfig> | null;
  mcp?: Record<string, McpConfig> | null;
  models?: { large?: SelectedModel; small?: SelectedModel; worker?: SelectedModel } | null;
  options?: {
    disabled_skills?: string[] | null;
    language?: AgentLanguage;
    default_mode?: string;
    disable_activity?: boolean;
    disable_memory?: boolean;
    /** Left out of the lists, each as "provider/model". */
    hidden_models?: string[] | null;
  } | null;
}

export type OptionKey =
  | "language"
  | "default_mode"
  | "orchestrator"
  | "strata"
  | "disable_activity"
  | "disable_memory"
  | "hidden_models";
export type OptionValue = string | boolean | string[];

/** What Vatra remembers between chats. */
export interface MemoryNotes {
  /** About the person, for every project. */
  user: string[];
  project: string[];
}

export type StrataLevel = "base" | "ridge" | "peak" | "summit";

/** A Strata level as it would run now. */
export interface StrataLevelInfo {
  level: StrataLevel;
  /** Zero means no limit. */
  limits: { context_tokens: number; output_tokens: number };
  model: SelectedModel;
  /** The model was picked for this level. */
  chosen: boolean;
  /** The picked one can't be used now, so another stands in for it. */
  unavailable?: boolean;
}

export interface Strata {
  /** Empty when messages run without a level. */
  level: StrataLevel | "";
  levels: StrataLevelInfo[];
}

/** How work is split between the chat's model and a cheaper one. */
export interface Orchestrator {
  enabled: boolean;
  worker: SelectedModel;
  /** False while the worker is the small model for want of a choice. */
  chosen: boolean;
  /** Why it does nothing although it is on. */
  problem?: "same_model" | "unavailable";
}

/** What requests used. Tokens leave out those read from the cache. */
export interface Totals {
  requests: number;
  tokens: number;
  input: number;
  output: number;
  cache_read: number;
  cost: number;
}

export interface UsagePart extends Totals {
  kind?: "chat" | "helper" | "service";
  provider: string;
  model: string;
}

export interface ChatUsage {
  total: Totals;
  parts: UsagePart[] | null;
  /** How much more the helpers would have cost on the chat's own model. */
  saved: number;
}

export interface ActivityReport {
  /** The first and the last day, as 2027-01-31. */
  from: string;
  to: string;
  /** Only the days with something in them. */
  days: (Totals & { date: string })[] | null;
  total: Totals;
  models: UsagePart[] | null;
  projects: (Totals & { path: string })[] | null;
  streak: number;
  longest_streak: number;
  saved: number;
  /** All the time there are records of, whatever the period. */
  ever: { first?: string; days: number; longest_streak: number; total: Totals };
  /** Projects that could not be read. */
  unread?: string[] | null;
}

export interface AgentInfo {
  is_busy: boolean;
  is_ready: boolean;
  model?: ModelInfo;
  model_cfg?: SelectedModel;
  /** "coder", or "plan" while Vatra only plans. */
  main_agent?: string;
}

/** What answers in one chat, which keeps its model when the default changes. */
export type ChatAgent = Pick<AgentInfo, "is_busy" | "model" | "model_cfg">;

/** A value a command asks for before it runs. */
export interface CommandArgument {
  id: string;
  title: string;
  description?: string;
  required?: boolean;
}

/** A prompt of one's own. Its id starts with "user:" or "project:". */
export interface CustomCommand {
  id: string;
  content: string;
  arguments?: CommandArgument[] | null;
}

/** A helper of the user: instructions in a file that Vatra hands tasks to. */
export interface OwnAgent {
  name: string;
  /** Tells Vatra when to call it. */
  description?: string;
  access?: "read" | "write";
  /** "provider/model", or empty for the model of the chat. */
  model?: string;
  instructions: string;
  scope?: "project" | "global";
}

/** A prompt an MCP server offers. */
export interface McpPrompt {
  id: string;
  title?: string;
  description?: string;
  prompt_id: string;
  client_id: string;
  arguments?: CommandArgument[] | null;
}

export interface SkillInfo {
  id: string;
  name: string;
  description?: string;
  label?: string;
  source?: "system" | "user" | "project" | string;
  /** Who the skill names as its author. */
  author?: string;
}

/** A hosted provider to choose from. */
export interface CatalogProvider {
  id: string;
  name: string;
  type: string;
  base_url?: string;
  /** Names in ${} in base_url to fill in. */
  variables?: string[];
  /** The variable that holds the key by custom, and whether it is set. */
  env?: string;
  env_set?: boolean;
  doc?: string;
  sign_in?: "aws" | "google" | "copilot" | string;
  models: string[] | null;
}

/** A program that serves models on this computer. */
export interface LocalServer {
  id: string;
  name: string;
  type: string;
  base_url: string;
  running: boolean;
  models?: string[] | null;
}

/** What Vatra does without asking first. */
export interface Permissions {
  edit: boolean;
  read: boolean;
  web: boolean;
}

export type PermissionMode = "normal" | "auto" | "yolo" | "sysadmin";

/** A folder Iskro was used in. */
export interface Project {
  path: string;
  last_accessed: string;
}

export interface PingResult {
  ok: boolean;
  status_code?: number;
  latency_ms: number;
  models?: string[];
  error?: string;
}

export interface McpTestResult {
  ok: boolean;
  latency_ms?: number;
  detail?: string;
  error?: string;
}

/** The screen lock. sealed: the core has just started and reads nothing yet. */
export interface LockState {
  enabled: boolean;
  locked: boolean;
  sealed: boolean;
  /** Whether an agent works, and whether one waits for an answer. */
  busy: boolean;
  waiting: boolean;
}

export interface GitChange {
  path: string;
  old_path?: string;
  /** "written" is a file that a command wrote, without lines to compare. */
  status: "added" | "modified" | "deleted" | "renamed" | "written" | string;
  added: number;
  removed: number;
  binary?: boolean;
}

export interface GitChanges {
  repository: boolean;
  branch: string;
  files: GitChange[];
}

export interface GitDiff {
  path: string;
  diff: string;
  truncated?: boolean;
}

export interface FileContent {
  path: string;
  content: string;
  size: number;
  binary?: boolean;
  truncated?: boolean;
}

export interface TerminalInfo {
  id: string;
  session_id: string;
  command: string;
  working_dir: string;
  title?: string;
  user_opened: boolean;
  private: boolean;
  user_controlled: boolean;
  exited: boolean;
  exit_code: number;
}

/** A run of cells of one style. A color is a palette index or "#rrggbb". */
export interface TerminalSpan {
  text: string;
  fg?: string;
  bg?: string;
  bold?: boolean;
  faint?: boolean;
  italic?: boolean;
  underline?: boolean;
  reverse?: boolean;
  strikethrough?: boolean;
}

export interface TerminalScreen {
  terminal: TerminalInfo;
  version: number;
  cols: number;
  rows: number;
  cursor: { x: number; y: number; hidden?: boolean };
  lines: TerminalSpan[][];
}
