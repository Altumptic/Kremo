// The activity calendar: weeks, shades and short numbers.
import { tr, uiLang } from "./i18n";
import type { ActivityReport, ModelInfo, Totals } from "./types";

export type Metric = "tokens" | "cost" | "requests";

export const LEVELS = 4;
const WEEKS = 53;
const DAY = 86_400_000;

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A date some days away. */
export const shift = (date: string, days: number): string => dateOf(time(date) + days * DAY);

/**
 * Gives a value its shade, from 0 for nothing to LEVELS. Days are compared to
 * a busy one, not to the busiest: one huge day would make the others look empty.
 */
export function scaleOf(values: number[]): (value: number) => number {
  const some = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!some.length) return () => 0;
  const busy = some[Math.ceil(0.9 * some.length) - 1];
  return (v) => (v <= 0 ? 0 : Math.min(LEVELS, Math.ceil((v / busy) * LEVELS)));
}

export const daysIn = (year: number): number => (time(`${year + 1}-01-01`) - time(`${year}-01-01`)) / DAY;

/**
 * The calendar year to show before the one shown, where zero stands for the
 * year that ends today. Zero when nothing is older.
 */
export function earlier(report: ActivityReport, year: number, today = new Date()): number {
  const first = report.ever?.first;
  if (!first || first >= report.from) return 0;
  return (year || today.getFullYear()) - 1;
}

/** The year after the one shown, see earlier. */
export const later = (year: number, today = new Date()): number =>
  !year || year + 1 >= today.getFullYear() ? 0 : year + 1;

export interface CalendarDay {
  date: string;
  level: number;
  totals?: Totals;
}

/** A year of weeks from Monday to Sunday. The last one ends with the report. */
export function weeksOf(report: ActivityReport, metric: Metric): CalendarDay[][] {
  const last = time(report.to);
  const monday = last - ((new Date(last).getUTCDay() + 6) % 7) * DAY;
  const days = new Map((report.days ?? []).map((d) => [d.date, d]));
  const weeks = Array.from({ length: WEEKS }, (_, week) => {
    const start = monday - (WEEKS - 1 - week) * 7 * DAY;
    return Array.from({ length: 7 }, (_, n) => start + n * DAY)
      .filter((ms) => ms <= last)
      .map((ms): CalendarDay => ({ date: dateOf(ms), level: 0, totals: days.get(dateOf(ms)) }));
  });
  const scale = scaleOf(weeks.flat().map((d) => d.totals?.[metric] ?? 0));
  for (const day of weeks.flat()) day.level = scale(day.totals?.[metric] ?? 0);
  return weeks;
}

/** Where a month's name goes: the first week that starts in it. */
export function monthsOf(weeks: CalendarDay[][]): { week: number; name: string }[] {
  const out: { week: number; name: string }[] = [];
  weeks.forEach(([first], week) => {
    const month = first.date.slice(0, 7);
    if (week ? weeks[week - 1][0].date.startsWith(month) : !weeks[2]?.[0].date.startsWith(month)) return;
    if (week > weeks.length - 2) return;
    out.push({ week, name: format(first.date, { month: "short" }) });
  });
  return out;
}

const locale = () => (uiLang() === "uk" ? "uk-UA" : "en-GB");
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(time(date)).toLocaleDateString(locale(), { ...options, timeZone: "UTC" });

export const dayName = (date: string): string =>
  format(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** "3 March 2025". */
export const dateName = (date: string): string => format(date, { day: "numeric", month: "long", year: "numeric" });

/** A count in few characters: 950, 1.2K, 34M. */
export function short(n: number): string {
  let unit = "";
  for (const next of ["K", "M", "B"]) {
    if (n < 999.5) break;
    n /= 1000;
    unit = next;
  }
  return (unit && n < 99.95 ? n.toFixed(1).replace(/\.0$/, "") : n.toFixed(0)) + unit;
}

export const money = (cost: number): string => (cost > 0 && cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`);

export const show = (metric: Metric, t: Totals | undefined): string =>
  metric === "cost" ? money(t?.cost ?? 0) : metric === "requests" ? String(t?.requests ?? 0) : short(t?.tokens ?? 0);

/** "3 days", with the endings of the interface's language. */
export function count(n: number, en: [string, string], uk: [string, string, string]): string {
  const form = { one: 0, few: 1 }[new Intl.PluralRules("uk").select(n) as string] ?? 2;
  return `${n} ${tr(en[n === 1 ? 0 : 1], uk[form])}`;
}

/**
 * How much cheaper the worker is than the brain, at three input tokens to one
 * of output. Empty when there is no saving to speak of or no price to compare.
 */
export function cheaper(brain: ModelInfo | undefined, worker: ModelInfo | undefined): string {
  const blend = (m: ModelInfo | undefined) => (3 * (m?.pricing?.input ?? 0) + (m?.pricing?.output ?? 0)) / 4;
  const dear = blend(brain);
  if (!worker || dear <= 0) return "";
  const cheap = blend(worker);
  if (cheap <= 0) return tr("free", "безплатно");
  const ratio = dear / cheap < 10 ? Math.round((dear / cheap) * 2) / 2 : Math.round(dear / cheap);
  if (dear / cheap < 1.5) return "";
  const times = Number.isInteger(ratio)
    ? count(ratio, ["time", "times"], ["раз", "рази", "разів"])
    : `${ratio.toLocaleString(locale())} ${tr("times", "раза")}`;
  return tr(`${times} cheaper`, `у ${times} дешевше`);
}
