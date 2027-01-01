// How hard a model thinks: a level, or on and off.
import { tr } from "./i18n";
import type { ModelInfo, SelectedModel } from "./types";

export interface Effort {
  now: string;
  options: [id: string, name: string][];
  /** What to change in the selected model for an option. */
  pick: (id: string) => Partial<SelectedModel>;
}

const levelName = (id: string, display: string): string =>
  ({
    none: tr("None", "Без роздумів"),
    minimal: tr("Minimal", "Мінімальна"),
    low: tr("Low", "Низька"),
    medium: tr("Medium", "Середня"),
    high: tr("High", "Висока"),
    xhigh: tr("Extra high", "Дуже висока"),
    max: tr("Max", "Найвища"),
  })[id] ?? (display || id);

/** Null for a model that does not think, or whose thinking can't be changed. */
export function effortOf(model: ModelInfo | undefined, chosen: SelectedModel | undefined): Effort | null {
  const reasoning = model?.reasoning;
  if (!reasoning?.thinking || reasoning.thinking === "never") return null;
  const levels = reasoning.effort_levels ?? [];
  if (levels.length) {
    const known = levels.some((l) => l.value === chosen?.reasoning_effort);
    return {
      now: (known && chosen?.reasoning_effort) || reasoning.default_effort_level || "",
      options: levels.map((l) => [l.value, levelName(l.value, l.display)]),
      pick: (id) => ({ reasoning_effort: id }),
    };
  }
  if (reasoning.thinking === "always") return null;
  return {
    now: chosen?.think ? "on" : "off",
    options: [
      ["off", tr("Off", "Вимкнено")],
      ["on", tr("On", "Увімкнено")],
    ],
    pick: (id) => ({ think: id === "on" }),
  };
}
