import { describe, expect, it } from "vitest";
import { mentionAt } from "./attach";
import { freeName, importServers, literal, parsePairs, patternOf } from "./mcp";

describe("importServers", () => {
  it("reads what other agents write", () => {
    const claude = `{ "mcpServers": { "my files": { "command": "npx", "args": ["-y", "x"], "env": { "KEY": "a$b", "T": "\${env:TOKEN}" } } } }`;
    expect(importServers(claude)).toEqual([{ name: "my-files", type: "stdio", command: "npx", args: ["-y", "x"], env: { KEY: "a\\$b", T: "${TOKEN}" } }]);
    const code = `{ // a comment\n "servers": { "docs": { "type": "http", "url": "https://x.dev/mcp", }, } }`;
    expect(importServers(code)).toMatchObject([{ name: "docs", type: "http", url: "https://x.dev/mcp" }]);
    expect(importServers(`{"mcpServers":{"думки":{"command":"x"}}}`)[0].name).toBe("server");
    expect(importServers(`{"mcp":{"a":{"type":"local","command":["uvx","b","c"],"environment":{"K":"v"}}}}`)).toEqual([{ name: "a", type: "stdio", command: "uvx", args: ["b", "c"], env: { K: "v" } }]);
    expect(importServers(`"weather": { "url": "https://x.dev/sse" },`)).toMatchObject([{ name: "weather", type: "sse" }]);
    expect(importServers(`{"command":"node","args":["s.js"]}`)).toMatchObject([{ name: "server", command: "node" }]);
  });
  it("finds nothing in anything else", () => {
    for (const text of ["", "npx -y x", "[]", "{}", `{"mcpServers":{"a":{}}}`, `{"mcpServers":{"a":{"url":"file:///etc"}}}`]) expect(importServers(text)).toEqual([]);
  });
});

it("keeps commands out of values", () => {
  expect(literal("$(rm -rf x) `y` \\z ${OK} ${a-b}")).toBe("\\$(rm -rf x) \\`y\\` \\\\z ${OK} \\${a-b}");
});

it("reads pairs and frees names", () => {
  expect(parsePairs("A=1=2\n\n =x\nB = c", "=")).toEqual({ A: "1=2", B: "c" });
  expect(parsePairs("", "=")).toBeUndefined();
  expect(freeName("a", ["a", "a-2"])).toBe("a-3");
});

it("sews a mirrored pattern that belongs to the name", () => {
  const p = patternOf("notion");
  expect(p).toEqual(patternOf("notion"));
  expect(p).not.toEqual(patternOf("linear"));
  expect(p).toHaveLength(9);
  for (const row of p) expect([...row].reverse().join("")).toBe(row);
  expect([...p].reverse()).toEqual(p);
});

it("finds the file being named", () => {
  expect(mentionAt("see @src/a", 10)).toEqual({ from: 4, query: "src/a" });
  expect(mentionAt("@", 1)).toEqual({ from: 0, query: "" });
  expect(mentionAt("me@mail.com", 11)).toBeNull();
  expect(mentionAt("@a b", 4)).toBeNull();
});
