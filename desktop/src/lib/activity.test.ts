import { afterEach, describe, expect, it } from "vitest";
import { cheaper, count, daysIn, earlier, later, LEVELS, monthsOf, money, scaleOf, shift, short, weeksOf } from "./activity";
import { setUiLang } from "./i18n";
import type { ActivityReport, Totals } from "./types";

const totals = (tokens: number): Totals => ({ requests: 1, tokens, input: tokens, output: 0, cache_read: 0, cost: 0 });
const report = (days: [string, number][]): ActivityReport => ({
  from: "2026-03-05",
  to: "2027-03-10",
  days: days.map(([date, tokens]) => ({ date, ...totals(tokens) })),
  total: totals(0),
  models: [],
  projects: [],
  streak: 0,
  longest_streak: 0,
  saved: 0,
  ever: { days: 0, longest_streak: 0, total: totals(0) },
});

afterEach(() => setUiLang("en"));

describe("calendar", () => {
  it("has a year of weeks that start on Monday and end today", () => {
    const weeks = weeksOf(report([["2027-03-08", 1000], ["2027-03-10", 400]]), "tokens");
    expect(weeks).toHaveLength(53);
    expect(weeks[0][0].date).toBe("2026-03-09");
    expect(weeks[52].map((d) => [d.date, d.level])).toEqual([["2027-03-08", 4], ["2027-03-09", 0], ["2027-03-10", 2]]);
    const months = monthsOf(weeks);
    expect(months[0]).toEqual({ week: 0, name: "Mar" });
    expect(months).toHaveLength(13);
  });

  it("survives a report without days", () => {
    expect(weeksOf({ ...report([]), days: null }, "cost").flat().every((d) => d.level === 0)).toBe(true);
  });

  it("does not let one huge day empty the others", () => {
    const scale = scaleOf([0, 10, 20, 30, 40, 40, 40, 40, 40, 40, 1_000_000]);
    expect([0, 0.001, 10, 20, 30, 40, 1_000_000].map(scale)).toEqual([0, 1, 1, 2, 3, LEVELS, LEVELS]);
  });

  it("steps over months", () => {
    expect(shift("2027-03-01", -1)).toBe("2027-02-28");
  });
});

it("writes numbers briefly", () => {
  expect([0, 950, 1000, 1234, 99_949, 123_456, 999_600, 5_200_000_000].map(short)).toEqual([
    "0", "950", "1K", "1.2K", "99.9K", "123K", "1M", "5.2B",
  ]);
  expect([0, 0.004, 12.345].map(money)).toEqual(["$0.00", "<$0.01", "$12.35"]);
});

describe("words", () => {
  const at = (ratio: number) => ({ id: "w", pricing: { input: 5 / ratio, output: 25 / ratio } });
  const brain = at(1);

  it("compare prices", () => {
    expect(cheaper(brain, at(20))).toBe("20 times cheaper");
    expect(cheaper(brain, { id: "w", pricing: { input: 0, output: 0 } })).toBe("free");
    expect(cheaper(brain, at(1.2))).toBe("");
    expect(cheaper({ id: "b" }, at(2))).toBe("");
    setUiLang("uk");
    expect([21, 3, 12, 2.5].map((n) => cheaper(brain, at(n)))).toEqual([
      "у 21 раз дешевше", "у 3 рази дешевше", "у 12 разів дешевше", "у 2,5 раза дешевше",
    ]);
  });

  it("decline counts", () => {
    setUiLang("uk");
    const days = (n: number) => count(n, ["day", "days"], ["день", "дні", "днів"]);
    expect([1, 2, 5, 11, 21, 0].map(days)).toEqual(["1 день", "2 дні", "5 днів", "11 днів", "21 день", "0 днів"]);
  });
});

it("turns years", () => {
  const today = new Date(2027, 2, 10);
  const r = { ...report([]), ever: { first: "2025-06-01", days: 3, longest_streak: 1, total: totals(5) } };
  expect(earlier(r, 0, today)).toBe(2026);
  expect(earlier({ ...r, from: "2026-01-01" }, 2026, today)).toBe(2025);
  expect(earlier({ ...r, from: "2025-01-01" }, 2025, today)).toBe(0);
  expect(earlier(report([]), 0, today)).toBe(0);
  expect([later(2025, today), later(2026, today), later(0, today)]).toEqual([2026, 0, 0]);
  expect([daysIn(2024), daysIn(2026)]).toEqual([366, 365]);
});
