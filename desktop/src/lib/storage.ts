// Versioned, safely parsed persistence of UI state in localStorage.
// Never put API keys or tokens here: free text that looks like one is dropped.
import { containsSecret } from "./secrets";

export const STORAGE_KEY = "iskro.ui";
/** Before Iskro got its name. */
const FORMER_KEY = "kremo.ui";
export const STORAGE_VERSION = 2;

export const TABS = ["chat", "providers", "mcp", "skills", "activity", "qr"] as const;
export type Tab = (typeof TABS)[number];

export const THEMES = [
  "altumptic",
  "graphite",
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
  /** The icon of the app. The shell keeps a copy for the next start. */
  icon: ["dark", "light", "red"],
  textSize: ["normal", "small", "large"],
  chatWidth: ["normal", "narrow", "wide"],
  motion: ["full", "calm"],
  sendKey: ["enter", "ctrl-enter"],
  thoughts: ["closed", "open", "hidden"],
  steps: ["closed", "open"],
  startPage: ["last", "new"],
  /** Minutes without input before the screen locks, once there is a passcode. */
  autoLock: ["off", "1", "5", "60"],
  /** Where a link in a chat opens: the side panel or the user's browser. */
  links: ["panel", "browser"],
  /** When the computer may not fall asleep. */
  awake: ["off", "working", "always"],
  /** Whether pictures of the web in an answer load by themselves. */
  webImages: ["ask", "always"],
  /** When Iskro makes itself heard: always, or only behind another window. */
  soundWhen: ["always", "away", "off"],
} as const;

/** Preferences that are on or off, with their defaults. */
export const SWITCHES = {
  /** The mascot on a new chat. */
  mascot: true,
  /** Suggested tasks on a new chat. */
  ideas: true,
  /** The taskbar button while the window is in the background. */
  flash: true,
  /** The screen stays on as well while the computer is kept awake. */
  awakeScreen: false,
  /** Closing the window ends Iskro instead of hiding it to the tray. */
  quitOnClose: false,
};

type Choices = { [K in keyof typeof CHOICES]: (typeof CHOICES)[K][number] };
export type Prefs = Choices & typeof SWITCHES & { theme: ThemeChoice };

export const defaultPrefs = (): Prefs => ({
  ...(Object.fromEntries(Object.entries(CHOICES).map(([k, v]) => [k, v[0]])) as Choices),
  ...SWITCHES,
  theme: "altumptic",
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

export const PANEL_TABS = ["home", "review", "files", "terminal", "browser"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
export const PANEL_MIN = 320;
export const PANEL_MAX = 1100;

/** Where the agent works. Whole: anywhere on the computer, from home. */
export interface Place {
  path: string;
  whole: boolean;
}

export interface SavedPage {
  url: string;
  title: string;
}
export const PAGES_MAX = 20;

/** What the side panel of one project was left like. */
export interface PanelState {
  open: boolean;
  tab: PanelTab;
  /** The tabs of its browser, and the one in front. */
  pages: SavedPage[];
  page: number;
  /** The file it shows: a path from a folder, "" being the project's own. */
  file: { dir: string; path: string } | null;
}
/** Projects whose panel is remembered. */
const PANELS_MAX = 40;

export interface UiState extends Prefs {
  version: typeof STORAGE_VERSION;
  tab: Tab;
  /** The folder the user opened, or null for the one Iskro started in. */
  place: Place | null;
  /** The other folders of a project, by its main one. */
  rootsByProject: Record<string, string[]>;
  /** Selected session per project folder. */
  sessionByProject: Record<string, string>;
  widgetSessionByProject: Record<string, string>;
  /** Unsent prompt per session id ("new" before a session exists). */
  drafts: Record<string, string>;
  widgetDraft: string;
  activeModel: string;
  logsOpen: boolean;
  sidebarOpen: boolean;
  /** Whether the panel of a project seen for the first time is open. */
  panelOpen: boolean;
  panelWidth: number;
  /** By project, see placeKey. The latest used is the last. */
  panels: Record<string, PanelState>;
  /** The entry of the registry a connected server came from, by its name. */
  mcpOffers: Record<string, string>;
  /** The greeting of the first launch was shown. */
  greeted: boolean;
  skillDraft: SkillDraft | null;
}

export const defaultState = (): UiState => ({
  version: STORAGE_VERSION,
  tab: "chat",
  place: null,
  rootsByProject: {},
  sessionByProject: {},
  widgetSessionByProject: {},
  drafts: {},
  widgetDraft: "",
  activeModel: "",
  logsOpen: false,
  sidebarOpen: true,
  panelOpen: true,
  panelWidth: 400,
  panels: {},
  mcpOffers: {},
  greeted: false,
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

/**
 * Upgrades older shapes. Version 0 is the unversioned {tab, drafts} shape.
 * Version 1 stored Graphite, its default, for everyone who chose no theme.
 */
function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  const version = typeof raw.version === "number" ? raw.version : 0;
  if (version > 1) return raw;
  const theme = raw.theme === "graphite" ? "altumptic" : raw.theme;
  return { ...raw, theme, version: 2 };
}

function parsePanel(v: unknown, open: boolean): PanelState {
  const data = isObj(v) ? v : {};
  const { file } = data;
  return {
    open: bool(data.open, open),
    tab: PANEL_TABS.includes(data.tab as PanelTab) ? (data.tab as PanelTab) : "home",
    pages: Array.isArray(data.pages)
      ? data.pages
          .filter(isObj)
          .map((p) => ({ url: str(p.url), title: str(p.title) }))
          .filter((p) => /^https?:\/\//.test(p.url))
          .slice(0, PAGES_MAX)
      : [],
    page: typeof data.page === "number" && data.page >= 0 ? Math.floor(data.page) : 0,
    file: isObj(file) && str(file.path) ? { dir: str(file.dir), path: str(file.path) } : null,
  };
}

/** The panel of a project as it was left, or a fresh one. */
export const panelOf = (state: UiState, project: string): PanelState =>
  state.panels[project] ?? parsePanel(null, state.panelOpen);

/** What to store after the panel of a project changed. */
export function withPanel(state: UiState, project: string, change: Partial<PanelState>): Partial<UiState> {
  const { [project]: now, ...others } = state.panels;
  const rest = Object.entries(others).slice(1 - PANELS_MAX);
  return { panels: { ...Object.fromEntries(rest), [project]: { ...(now ?? panelOf(state, project)), ...change } } };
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
  const place = isObj(data.place) && str(data.place.path);
  return {
    ...parsePrefs(data),
    version: STORAGE_VERSION,
    tab: TABS.includes(data.tab as Tab) ? (data.tab as Tab) : base.tab,
    place: place ? { path: place, whole: isObj(data.place) && data.place.whole === true } : null,
    rootsByProject: isObj(data.rootsByProject)
      ? Object.fromEntries(
          Object.entries(data.rootsByProject).map(([k, v]) => [
            k,
            Array.isArray(v) ? v.filter((r): r is string => typeof r === "string") : [],
          ]),
        )
      : {},
    sessionByProject: stringMap(data.sessionByProject),
    widgetSessionByProject: stringMap(data.widgetSessionByProject),
    drafts: stringMap(data.drafts),
    widgetDraft: str(data.widgetDraft),
    activeModel: str(data.activeModel),
    logsOpen: bool(data.logsOpen, base.logsOpen),
    sidebarOpen: bool(data.sidebarOpen, base.sidebarOpen),
    panelOpen: bool(data.panelOpen, base.panelOpen),
    panelWidth:
      typeof data.panelWidth === "number" && Number.isFinite(data.panelWidth)
        ? Math.min(PANEL_MAX, Math.max(PANEL_MIN, data.panelWidth))
        : base.panelWidth,
    panels: isObj(data.panels)
      ? Object.fromEntries(Object.entries(data.panels).map(([k, v]) => [k, parsePanel(v, base.panelOpen)]))
      : {},
    mcpOffers: stringMap(data.mcpOffers),
    greeted: bool(data.greeted, base.greeted),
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
    // What follows the "?" often signs someone in.
    panels: Object.fromEntries(
      Object.entries(state.panels).map(([k, panel]) => [
        k,
        { ...panel, pages: panel.pages.map((p) => (containsSecret(p.url) ? { ...p, url: p.url.split(/[?#]/, 1)[0] } : p)) },
      ]),
    ),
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

/** What the person wrote and did not send. */
type Unsent = Pick<UiState, "drafts" | "widgetDraft" | "skillDraft">;

/** While a passcode is set, unsent text lives here and not on disk. */
let kept: Unsent | null = null;

/** Keeps unsent text off the disk, or lets it be stored again. */
export function keepDraftsPrivate(on: boolean, store: KeyValueStore | null = browserStore()) {
  if (on === Boolean(kept)) return;
  const { drafts, widgetDraft, skillDraft } = loadState(store);
  kept = on ? { drafts, widgetDraft, skillDraft } : null;
  updateState(() => ({ drafts, widgetDraft, skillDraft }), store);
}

export function loadState(store: KeyValueStore | null = browserStore()): UiState {
  try {
    return { ...parseState(store?.getItem(STORAGE_KEY) ?? store?.getItem(FORMER_KEY) ?? null), ...kept };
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
  let stored = next;
  if (kept) {
    kept = { drafts: next.drafts, widgetDraft: next.widgetDraft, skillDraft: next.skillDraft };
    stored = { ...next, drafts: {}, widgetDraft: "", skillDraft: null };
  }
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Persistence is a convenience; a full or blocked store is not an error.
  }
  return next;
}
