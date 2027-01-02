import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  defaultState,
  keepDraftsPrivate,
  loadState,
  panelOf,
  parseState,
  STORAGE_KEY,
  THEMES,
  updateState,
  withPanel,
  type KeyValueStore,
} from "./storage";

const memory = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
};

describe("parseState", () => {
  it("falls back to defaults for missing, broken or newer data", () => {
    for (const bad of [null, "", "{", "[]", "3", JSON.stringify({ version: 99, tab: "qr" })]) {
      expect(parseState(bad)).toEqual(defaultState());
    }
  });

  it("migrates unversioned data and drops invalid fields", () => {
    const state = parseState(
      JSON.stringify({ tab: "mcp", drafts: { a: "hi", b: 4 }, logsOpen: "yes", skillDraft: 1 }),
    );
    expect(state.tab).toBe("mcp");
    expect(state.drafts).toEqual({ a: "hi" });
    expect(state.logsOpen).toBe(false);
    expect(state.skillDraft).toBeNull();
    expect(parseState(JSON.stringify({ version: 1, tab: "nope" })).tab).toBe("chat");
  });
});

describe("version 1", () => {
  it("moves its default theme to Altumptic and keeps chosen ones", () => {
    const theme = (t: string) => parseState(JSON.stringify({ version: 1, theme: t })).theme;
    expect(theme("graphite")).toBe("altumptic");
    expect(theme("frost")).toBe("frost");
    expect(parseState(JSON.stringify({ version: 2, theme: "graphite" })).theme).toBe("graphite");
  });
});

describe("side panel", () => {
  it("keeps its width within bounds and drops unknown tabs", () => {
    const panel = (o: object) => parseState(JSON.stringify({ version: 2, ...o }));
    expect(panel({ panelWidth: 9 }).panelWidth).toBe(320);
    expect(panel({ panelWidth: "wide" }).panelWidth).toBe(400);
    const tab = (t: string) => panel({ panels: { a: { tab: t } } }).panels.a.tab;
    expect(tab("review")).toBe("review");
    expect(tab("plugins")).toBe("home");
  });
  it("belongs to its project", () => {
    const store = memory();
    updateState((s) => withPanel(s, "a", { open: false, tab: "files", file: { dir: "", path: "x.ts" } }), store);
    updateState((s) => withPanel(s, "b", { pages: [{ url: "https://x.test/?access_token=abcdefghijklmnopqrstuvwx1234", title: "x" }] }), store);
    expect(panelOf(loadState(store), "a")).toEqual({ open: false, tab: "files", pages: [], page: 0, file: { dir: "", path: "x.ts" } });
    expect(panelOf(loadState(store), "b").tab).toBe("home");
    expect(panelOf(loadState(store), "c")).toEqual({ open: true, tab: "home", pages: [], page: 0, file: null });
  });
  it("remembers the projects used last", () => {
    const store = memory();
    for (let i = 0; i < 50; i++) updateState((s) => withPanel(s, `p${i}`, { tab: "files" }), store);
    updateState((s) => withPanel(s, "p20", { tab: "review" }), store);
    const names = Object.keys(loadState(store).panels);
    expect(names).toHaveLength(40);
    expect(names.at(-1)).toBe("p20");
    expect(names).toContain("p49");
  });
});

describe("drafts behind a passcode", () => {
  it("stay in memory only, and are stored again without one", () => {
    const store = memory();
    const disk = () => store.data.get(STORAGE_KEY) ?? "";
    updateState(() => ({ drafts: { a: "secret plan" }, widgetDraft: "secret note" }), store);
    expect(disk()).toContain("secret plan");
    keepDraftsPrivate(true, store);
    expect(disk()).not.toContain("secret");
    updateState((s) => ({ drafts: { ...s.drafts, b: "secret too" } }), store);
    expect(disk()).not.toContain("secret");
    expect(loadState(store).drafts).toEqual({ a: "secret plan", b: "secret too" });
    keepDraftsPrivate(false, store);
    expect(disk()).toContain("secret too");
    expect(loadState(store).widgetDraft).toBe("secret note");
  });
});

describe("preferences", () => {
  it("keeps known themes and replaces unknown ones", () => {
    const theme = (t: unknown) => parseState(JSON.stringify({ version: 1, theme: t })).theme;
    expect(theme("linen")).toBe("linen");
    expect(theme("system")).toBe("system");
    expect(theme("hotdog")).toBe(defaultState().theme);
  });

  it("keeps valid choices and switches and replaces the rest", () => {
    const state = parseState(
      JSON.stringify({ version: 1, lang: "uk", textSize: "huge", thoughts: "hidden", soundWhen: "away", flash: "no" }),
    );
    expect(state).toMatchObject({
      lang: "uk",
      textSize: "normal",
      thoughts: "hidden",
      soundWhen: "away",
      flash: true,
    });
  });

  it("has a token block for every theme", () => {
    const css = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");
    for (const id of THEMES) expect(css).toContain(`[data-theme="${id}"]`);
  });
});

describe("updateState", () => {
  it("merges with what another window stored", () => {
    const store = memory();
    updateState(() => ({ tab: "skills" }), store);
    updateState(() => ({ widgetDraft: "note" }), store);
    expect(loadState(store)).toMatchObject({ tab: "skills", widgetDraft: "note" });
  });

  it("never writes text that looks like a key", () => {
    const store = memory();
    const key = "sk-abcdefghijklmnopqrstuvwxyz";
    updateState(
      () => ({
        drafts: { a: `use ${key}`, b: "plain" },
        widgetDraft: key,
        skillDraft: { name: "x", description: "", content: key, scope: "project" },
      }),
      store,
    );
    expect(store.data.get(STORAGE_KEY)).not.toContain(key);
    expect(loadState(store).drafts).toEqual({ b: "plain" });
  });

  it("survives a store that throws", () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => updateState(() => ({ tab: "qr" }), broken)).not.toThrow();
  });
});

it("finds what the app stored when it was called Kremo", () => {
  const store = memory();
  store.setItem("kremo.ui", JSON.stringify({ version: 2, drafts: { a: "old" } }));
  expect(loadState(store).drafts).toEqual({ a: "old" });
  updateState(() => ({ drafts: { a: "new" } }), store);
  expect(loadState(store).drafts).toEqual({ a: "new" });
  expect(store.data.get(STORAGE_KEY)).toContain("new");
});
