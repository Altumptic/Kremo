import { afterEach, describe, expect, it } from "vitest";
import { compareTexts } from "./diff";
import { setUiLang } from "./i18n";
import { askTitle, describeStep } from "./tools";

afterEach(() => setUiLang("en"));

describe("describeStep", () => {
  it("prefers what the model says a command does", () => {
    const input = JSON.stringify({ command: "npm test", description: "Run the tests" });
    expect(describeStep("bash", input)).toEqual({ title: "Command", detail: "Run the tests" });
  });

  it("counts a plan and names the current item", () => {
    const todos = [
      { content: "Look", status: "completed" },
      { content: "Fix", status: "in_progress" },
    ];
    expect(describeStep("todos", JSON.stringify({ todos })).detail).toBe("1/2  Fix");
  });

  it("shows no JSON, also while the input is streaming", () => {
    expect(describeStep("todos", '{"todos":[{"con').detail).toBe("");
    expect(describeStep("edit", '{"file_pa').detail).toBe("");
    expect(describeStep("kremo_info", '{"a":1}').detail).toBe("");
  });

  it("reads the names of server tools and keeps unknown ones", () => {
    expect(describeStep("mcp__browser__navigate_page", '{"url":"https://a.b"}')).toEqual({ title: "Open a page", detail: "https://a.b" });
    expect(describeStep("mcp__my_db__run_query", "{}").title).toBe("my_db: run query");
    expect(describeStep("mcp_caido_list_sites", "{}").title).toBe("caido: list sites");
    expect(describeStep("something_new", "{}").title).toBe("something_new");
  });

  it("follows the interface language", () => {
    setUiLang("uk");
    expect(describeStep("view", '{"file_path":"a.js"}')).toEqual({ title: "Читання", detail: "a.js" });
    expect(askTitle("edit", { file_path: "D:\\a\\cart.js" })).toBe("Змінити cart.js?");
  });
});

describe("compareTexts", () => {
  const short = (a: string, b: string) =>
    compareTexts(a, b).map((l) => ({ add: "+", del: "-", same: " ", hunk: "@", note: "\\" })[l.kind] + l.text);

  it("shows a changed line with its surroundings", () => {
    expect(short("a\nb\nc\n", "a\nB\nc\n")).toEqual([" a", "-b", "+B", " c"]);
  });

  it("splits far changes and numbers the lines", () => {
    const a = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const b = a.map((l, i) => (i === 2 ? "x" : i === 25 ? "y" : l));
    const lines = compareTexts(a.join("\n"), b.join("\n"));
    expect(lines.filter((l) => l.kind === "hunk")).toHaveLength(1);
    expect(lines.find((l) => l.text === "y")?.after).toBe(26);
    expect(lines.find((l) => l.text === "l25")?.before).toBe(26);
  });

  it("handles new, emptied and equal files", () => {
    expect(short("", "a\nb")).toEqual(["+a", "+b"]);
    expect(short("a", "")).toEqual(["-a"]);
    expect(short("a\n", "a\n")).toEqual([]);
  });
});
