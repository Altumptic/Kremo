// Preferences of this app. Both windows share them through localStorage.
// What the agent itself follows, such as its language, lives in the core.
import { useSyncExternalStore } from "react";
import { setUiLang, tr, type UiLang } from "./i18n";
import {
  CHOICES,
  defaultPrefs,
  loadState,
  STORAGE_KEY,
  updateState,
  type Prefs,
  type ThemeId,
} from "./storage";

type Scheme = "light" | "dark";

export const THEME_INFO: { id: ThemeId; scheme: Scheme; label: () => string; hint: () => string }[] = [
  { id: "altumptic", scheme: "dark", label: () => "Altumptic", hint: () => tr("Black, ivory, crimson", "Чорне, біле, червоне") },
  { id: "graphite", scheme: "dark", label: () => tr("Graphite", "Графіт"), hint: () => tr("Warm sand and amber", "Теплий пісок і бурштин") },
  { id: "midnight", scheme: "dark", label: () => tr("Midnight", "Опівніч"), hint: () => tr("Deep navy", "Глибокий синій") },
  { id: "polissia", scheme: "dark", label: () => tr("Polissia", "Полісся"), hint: () => tr("Forest and honey", "Ліс і мед") },
  { id: "linen", scheme: "light", label: () => tr("Linen", "Льон"), hint: () => tr("Red thread on linen", "Червона нитка на льоні") },
  { id: "frost", scheme: "light", label: () => tr("Frost", "Іній"), hint: () => tr("Cool and bright", "Прохолодна і світла") },
  { id: "daltonized", scheme: "dark", label: () => tr("Colorblind dark", "Для дальтоніків, темна"), hint: () => tr("Blue against orange", "Синє проти помаранчевого") },
  { id: "daltonized-light", scheme: "light", label: () => tr("Colorblind light", "Для дальтоніків, світла"), hint: () => tr("Blue against orange", "Синє проти помаранчевого") },
];

const osLight = window.matchMedia("(prefers-color-scheme: light)");
const osCalm = window.matchMedia("(prefers-reduced-motion: reduce)");

export interface Settings extends Prefs {
  /** What the theme choice resolves to right now. */
  shown: ThemeId;
  /** Motion is off, by preference here or in the OS. */
  calm: boolean;
  /** The interface language in use. */
  ui: UiLang;
}

const read = (): Settings => {
  const state = loadState();
  const prefs = Object.fromEntries(
    Object.keys(defaultPrefs()).map((key) => [key, state[key as keyof Prefs]]),
  ) as Prefs;
  return {
    ...prefs,
    shown: prefs.theme === "system" ? (osLight.matches ? "linen" : "altumptic") : prefs.theme,
    calm: prefs.motion === "calm" || osCalm.matches,
    ui: prefs.lang === "system" ? (/^uk\b/i.test(navigator.language) ? "uk" : "en") : prefs.lang,
  };
};

let current = read();
setUiLang(current.ui);
let onScheme: (scheme: Scheme) => void = () => undefined;
const listeners = new Set<() => void>();

function refresh() {
  const next = read();
  // Drafts and other state share the store; ignore writes that are not ours.
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  setUiLang(next.ui);
  paint();
  listeners.forEach((fn) => fn());
}

function paint() {
  const root = document.documentElement;
  root.lang = current.ui;
  root.dataset.theme = current.shown;
  root.dataset.text = current.textSize;
  root.dataset.width = current.chatWidth;
  root.toggleAttribute("data-calm", current.calm);
  onScheme(THEME_INFO.find((t) => t.id === current.shown)?.scheme ?? "dark");
}

/** Paints the stored theme and follows the OS and the other window. */
export function startSettings(schemeChanged: (scheme: Scheme) => void) {
  onScheme = schemeChanged;
  osLight.addEventListener("change", refresh);
  osCalm.addEventListener("change", refresh);
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) refresh();
  });
  paint();
}

export function setPrefs(change: Partial<Prefs>) {
  updateState(() => change);
  refresh();
}

export const resetPrefs = () => setPrefs(defaultPrefs());

const SIZES: Prefs["textSize"][] = ["small", "normal", "large"];

/** Moves the text size one step, or back to normal for 0. */
export function stepTextSize(step: -1 | 0 | 1) {
  const at = SIZES.indexOf(current.textSize) + step;
  setPrefs({ textSize: step ? (SIZES[at] ?? current.textSize) : CHOICES.textSize[0] });
}

export const settings = (): Settings => current;

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Also what makes a memoized component follow the interface language. */
export const useSettings = (): Settings => useSyncExternalStore(subscribe, settings);
