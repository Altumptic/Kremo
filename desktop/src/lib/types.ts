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
  [key: string]: unknown;
}

export interface SelectedModel {
  provider: string;
  model: string;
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
}

export interface McpState {
  name?: string;
  /** "disabled" | "starting" | "connected" | "error" | "needs_auth" */
  state?: string;
  error?: string;
  tool_count?: number;
}

/** What the agent writes in; auto follows the person. */
export type AgentLanguage = "auto" | "en" | "uk";

export interface KremoConfig {
  providers?: Record<string, ProviderConfig> | null;
  mcp?: Record<string, McpConfig> | null;
  models?: { large?: SelectedModel; small?: SelectedModel } | null;
  options?: {
    disabled_skills?: string[] | null;
    language?: AgentLanguage;
    default_mode?: string;
  } | null;
}

export interface AgentInfo {
  is_busy: boolean;
  is_ready: boolean;
  model?: ModelInfo;
  model_cfg?: SelectedModel;
}

export interface SkillInfo {
  id: string;
  name: string;
  description?: string;
  label?: string;
  source?: "system" | "user" | "project" | string;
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
