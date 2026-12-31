import { describe, expect, it } from "vitest";
import { browserServer, isBrowserServer } from "./browserControl";
import { catalogMatches } from "./catalog";
import { describePlace, joinRoots, samePath, within } from "./places";
import { parseState } from "./storage";
import type { CatalogProvider } from "./types";

describe("places", () => {
  it("knows a Windows folder in any spelling, and a POSIX one by its case", () => {
    expect(samePath("D:\\Work\\", "d:/work")).toBe(true);
    expect(samePath("/home/a", "/home/A")).toBe(false);
    expect(joinRoots("D:\\a", ["D:\\b"], ["d:\\A", "D:\\b\\", "D:\\c"])).toEqual(["D:\\b", "D:\\c"]);
  });

  it("tells the agent of further folders only", () => {
    expect(describePlace("/a", false, [])).toBe("");
    expect(describePlace("/a", false, ["/b"])).toContain("- /b");
    expect(describePlace("C:\\Users\\u", true, ["C:\\", "D:\\"])).toContain("No project is open");
  });

  it("names files of another folder in full", () => {
    expect(within("", "src/a.ts")).toBe("src/a.ts");
    expect(within("/b/", "src/a.ts")).toBe("/b/src/a.ts");
    expect(within("D:\\b", "src/a.ts")).toBe("D:\\b\\src\\a.ts");
  });

  it("survives a broken store", () => {
    const state = parseState(JSON.stringify({ version: 2, place: { path: 3 }, rootsByProject: { a: ["b", 4], c: "d" } }));
    expect(state.place).toBeNull();
    expect(state.rootsByProject).toEqual({ a: ["b"], c: [] });
    expect(parseState(JSON.stringify({ version: 2, place: { path: "/x", whole: true } })).place).toEqual({ path: "/x", whole: true });
  });
});

describe("browser control", () => {
  it("drives Chrome and Firefox kinds, and never Tor", () => {
    const b = (kind: string) => ({ name: "x", path: "C:\\x y\\b.exe", kind });
    expect(browserServer(b("chromium"))?.args).toContain("C:\\x y\\b.exe");
    expect(isBrowserServer(browserServer(b("chromium"))!)).toBe(true);
    expect(isBrowserServer(browserServer(b("firefox"))!)).toBe(true);
    expect(browserServer(b("tor"))).toBeNull();
    expect(browserServer(b("other"))).toBeNull();
    expect(isBrowserServer({ command: "npx", args: ["@playwright/mcp@latest"] })).toBe(false);
  });
});

describe("catalog", () => {
  const p = (id: string, name: string, models: string[]): CatalogProvider => ({ id, name, type: "completions", models });
  it("finds providers by name, by what people call them and by model", () => {
    const list = [p("groq", "Groq", ["qwen3-32b"]), p("nvidia", "Nvidia", ["qwen3-1", "qwen3-2"]), p("alibaba", "Alibaba", ["qwen-max"]), p("xai", "xAI", ["grok-4"])];
    expect(catalogMatches(list, "Qwen").map((m) => [m.provider.id, m.models.length])).toEqual([["alibaba", 0], ["nvidia", 2], ["groq", 1]]);
    expect(catalogMatches(list, " ")).toHaveLength(4);
  });
});
