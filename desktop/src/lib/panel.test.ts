import { describe, expect, it } from "vitest";
import { asAddress, toAddress } from "./address";
import { parseDiff } from "./diff";
import { terminalKey } from "./terminalKeys";

describe("asAddress", () => {
  it("tells addresses from file names", () => {
    expect(asAddress("altumptic.com")).toBe("https://altumptic.com/");
    expect(asAddress("localhost:5173/a")).toBe("http://localhost:5173/a");
    expect(asAddress("127.0.0.1:3030")).toBe("http://127.0.0.1:3030/");
    expect(asAddress("http://x.test/?q=1")).toBe("http://x.test/?q=1");
    for (const file of ["main.go", "README.md", "src/App.tsx", "app", "два слова", "", "file:///c:/x", "javascript:alert(1)"]) {
      expect(asAddress(file), file).toBeNull();
    }
  });
  it("searches the web for the rest", () => {
    expect(toAddress("go slices")).toBe("https://duckduckgo.com/?q=go%20slices");
  });
});

describe("parseDiff", () => {
  it("numbers lines and does not take a removed '-- x' for a header", () => {
    const lines = parseDiff(
      ["diff --git a/q.sql b/q.sql", "--- a/q.sql", "+++ b/q.sql", "@@ -3,3 +3,3 @@ select", " a", "--- old", "+++ new", " b", "\\ No newline at end of file", ""].join("\n"),
    );
    expect(lines).toEqual([
      { kind: "hunk", text: "select" },
      { kind: "same", text: "a", before: 3, after: 3 },
      { kind: "del", text: "-- old", before: 4 },
      { kind: "add", text: "++ new", after: 4 },
      { kind: "same", text: "b", before: 5, after: 5 },
      { kind: "note", text: "\\ No newline at end of file" },
    ]);
  });
  it("reads hunks of one line", () => {
    expect(parseDiff("@@ -0,0 +1 @@\n+x\n")).toEqual([
      { kind: "hunk", text: "" },
      { kind: "add", text: "x", after: 1 },
    ]);
  });
});

describe("terminalKey", () => {
  const press = (key: string, code: string, on: object = {}) =>
    terminalKey({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, altGraph: false, ...on });
  it("types text and names the rest", () => {
    expect(press("ї", "BracketRight")).toEqual({ text: "ї" });
    expect(press("A", "KeyA", { shiftKey: true })).toEqual({ text: "A" });
    expect(press("ArrowUp", "ArrowUp")).toEqual({ key: "up" });
    expect(press("Tab", "Tab", { shiftKey: true })).toEqual({ key: "shift+tab" });
    expect(press("с", "KeyC", { ctrlKey: true })).toEqual({ key: "ctrl+c" });
    expect(press("@", "KeyQ", { ctrlKey: true, altKey: true, altGraph: true })).toEqual({ text: "@" });
    expect(press("Shift", "ShiftLeft", { shiftKey: true })).toBeNull();
    expect(press("Dead", "Quote")).toBeNull();
  });
});
