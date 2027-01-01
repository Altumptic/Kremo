// The Strata levels: how much model, context and tooling a message gets.
import { effortOf } from "./effort";
import { tr } from "./i18n";
import { modelName } from "./models";
import type { KremoConfig, Strata, StrataLevel, StrataLevelInfo } from "./types";

export const STRATA: StrataLevel[] = ["base", "ridge", "peak", "summit"];

export const strataName = (level: StrataLevel): string => level.toUpperCase();
export const strataNumber = (level: StrataLevel): string => `STRATA-0${STRATA.indexOf(level) + 1}`;

/** What a level is for. */
export const strataHint = (level: StrataLevel): string =>
  ({
    base: tr(
      "Quick questions, translation, small edits to text, logs. Only reads files.",
      "Швидкі питання, переклад, дрібні правки тексту, журнали. Файли лише читає.",
    ),
    ridge: tr(
      "Daily coding, changes to a file or a few, tests. Takes other tools when it needs them.",
      "Щоденна розробка, зміни в одному чи кількох файлах, тести. Решту інструментів бере за потреби.",
    ),
    peak: tr(
      "Hard architecture, audits, bugs nobody can place. Searches the project and checks the whole change.",
      "Складна архітектура, аудит, неочевидні помилки. Шукає потрібне в проєкті й перевіряє всю зміну.",
    ),
    summit: tr(
      "Systems from scratch, deep security audits, big migrations. Every tool, and subagents check the result.",
      "Системи з нуля, глибокий аудит безпеки, великі міграції. Усі інструменти, а результат перевіряють субагенти.",
    ),
  })[level];

/** The level messages run at, or nothing when they run without one. */
export const strataNow = (strata: Strata | null): StrataLevelInfo | undefined =>
  strata?.level ? strata.levels.find((l) => l.level === strata.level) : undefined;

/** The model of a level and how hard it thinks. */
export function strataModel(config: KremoConfig | null, info: StrataLevelInfo): { name: string; effort: string } {
  const { provider, model } = info.model;
  const known = config?.providers?.[provider]?.models?.find((m) => m.id === model);
  const effort = effortOf(known, info.model);
  return {
    name: modelName(config, provider, model),
    effort: effort?.options.find(([id]) => id === effort.now)?.[1] ?? "",
  };
}

export const strataLimit = (info: StrataLevelInfo): string => {
  const thousands = Math.round(info.limits.context_tokens / 1000);
  return thousands
    ? tr(`up to ${thousands}K tokens a request`, `до ${thousands} тис. токенів на запит`)
    : tr("no limit of tokens", "без обмеження токенів");
};
