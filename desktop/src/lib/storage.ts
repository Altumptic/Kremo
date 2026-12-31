// Versioned, safely parsed persistence of UI state in localStorage.
// Never put API keys or tokens here: free text that looks like one is dropped.
import { containsSecret } from "./secrets";

export const STORAGE_KEY = "kremo.ui";
export const STORAGE_VERSION = 1;

export const TABS = ["chat", "providers", "mcp", "skills", "qr"] as const;
export type Tab = (typeof TABS)[number];

export const THEMES = [
  "graphite",
  "altumptic",
  "midnight",
  "polissia",
  "linen",
  "frost",
  "daltonized",
  "daltonized-light",
] as const;
export type ThemeId = (typeof THEMES)[number];
export type ThemeChoice = ThemeId | "system";

/** Preferences with a fixed set of values. The first one is the default. */
export const CHOICES = {
  lang: ["system", "en", "uk"],
  textSize: ["normal", "small", "large"],
  chatWidth: ["normal", "narrow", "wide"],
  motion: ["full", "calm"],
  sendKey: ["enter", "ctrl-enter"],
  thoughts: ["closed", "open", "hidden"],
  steps: ["closed", "open"],
  startPage: ["last", "new"],
} as const;

/** Preferences that are on or off, with their defaults. */
export const SWITCHES = {
  /** The mascot on a new chat. */
  mascot: true,
  /** Suggested tasks on a new chat. */
  ideas: true,
  /** Signals while the window is in the background. */
  sound: false,
  flash: true,
};

type Choices = { [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] };
export type Prefs = Choices & typeof SWITCHES & { theme: ThemeChoice };

export const defaultPrefs = (): Prefs => ({
  ...(Object.fromEntries(Object.entries(CHOICES).map(([k, v]) => [k, v[0]])) as Choices),
  ...SWITCHES,
  theme: "graphite",
});

function parsePrefs(data: Record<string, unknown>): Prefs {
  const prefs: Record<string, unknown> = defaultPrefs();
  for (const [key, values] of Object.entries(CHOICES)) {
    if ((values as readonly unknown[]).includes(data[key])) prefs[key] = data[key];
  }
  for (const key of Object.keys(SWITCHES)) {
    if (typeof data[key] === "boolean") prefs[key] = data[key];
  }
  if (data.theme === "system" || THEMES.includes(data.theme as ThemeId)) prefs.theme = data.theme;
  return prefs as Prefs;
}

export interface SkillDraft {
  name: string;
  description: string;
  content: string;
  scope: "project" | "global";
}

export interface UiState extends Prefs {
  version: typeof STORAGE_VERSION;
  tab: Tab;
  /** Selected session per project folder. */
  sessionByProject: Record<string, string>;
  widgetSessionByProject: Record<string, string>;
  /** Unsent prompt per session id ("new" before a session exists). */
  drafts: Record<string, string>;
  widgetDraft: string;
  activeModel: string;
  logsOpen: boolean;
  sidebarOpen: boolean;
  skillDraft: SkillDraft | null;
}

export const defaultState = (): UiState => ({
  version: STORAGE_VERSION,
  tab: "chat",
  sessionByProject: {},
  widgetSessionByProject: {},
  drafts: {},
  widgetDraft: "",
  activeModel: "",
  logsOpen: false,
  sidebarOpen: true,
  skillDraft: null,
  ...defaultPrefs(),
});

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);

const bool = (v: unknown, fallback: boolean): boolean =>
  typeof v === "boolean" ? v : fallback;

function stringMap(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isObj(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === "string") out[k] = val;
    }
  }
  return out;
}

/** Upgrades older shapes. Version 0 is the unversioned {tab, drafts} shape. */
function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.version === "number" ? raw.version : 0;
  if (version === 0) return { ...raw, version: 1 };
  return raw;
}

export function parseState(json: string | null): UiState {
  const base = defaultState();
  if (!json) return base;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return base;
  }
  if (!isObj(raw)) return base;
  const data = migrate(raw);
  // A newer build wrote this; do not guess at its meaning.
  if (data.version !== STORAGE_VERSION) return base;

  const skill = data.skillDraft;
  return {
    ...parsePrefs(data),
    version: STORAGE_VERSION,
    tab: TABS.includes(data.tab as Tab) ? (data.tab as Tab) : base.tab,
    sessionByProject: stringMap(data.sessionByProject),
    widgetSessionByProject: stringMap(data.widgetSessionByProject),
    drafts: stringMap(data.drafts),
    widgetDraft: str(data.widgetDraft),
    activeModel: str(data.activeModel),
    logsOpen: bool(data.logsOpen, base.logsOpen),
    sidebarOpen: bool(data.sidebarOpen, base.sidebarOpen),
    skillDraft: isObj(skill)
      ? {
          name: str(skill.name),
          description: str(skill.description),
          content: str(skill.content),
          scope: skill.scope === "global" ? "global" : "project",
        }
      : null,
  };
}

function scrub(state: UiState): UiState {
  const clean = (s: string) => (containsSecret(s) ? "" : s);
  const drafts: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.drafts)) {
    if (v && !containsSecret(v)) drafts[k] = v;
  }
  const skill = state.skillDraft;
  return {
    ...state,
    drafts,
    widgetDraft: clean(state.widgetDraft),
    skillDraft: skill
      ? { ...skill, description: clean(skill.description), content: clean(skill.content) }
      : null,
  };
}

function browserStore(): KeyValueStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadState(store: KeyValueStore | null = browserStore()): UiState {
  try {
    return parseState(store?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return defaultState();
  }
}

/**
 * Applies a change to the freshest stored state, so that the main window and
 * the widget, which share one store, do not overwrite each other.
 */
export function updateState(
  change: (s: UiState) => Partial<UiState>,
  store: KeyValueStore | null = browserStore(),
): UiState {
  const current = loadState(store);
  const next = scrub({ ...current, ...change(current) });
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Persistence is a convenience; a full or blocked store is not an error.
  }
  return next;
}
