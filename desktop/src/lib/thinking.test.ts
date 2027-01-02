import { describe, expect, it } from "vitest";
import { asides, firstLine, splitThinking } from "./thinking";
import type { Message } from "./types";

describe("splitThinking", () => {
  it("takes thoughts out of the answer", () => {
    expect(splitThinking("<think>\nhm\n</think>\n\nDone.")).toEqual({ thinking: "hm", text: "Done." });
    expect(splitThinking("<Thinking>hm</thinking>Done.")).toEqual({ thinking: "hm", text: "Done." });
    expect(splitThinking("hm\nwell\n</think>\nDone.")).toEqual({ thinking: "hm\nwell", text: "Done." });
  });
  it("knows thoughts that are still being written", () => {
    expect(splitThinking("<think>I should")).toEqual({ thinking: "I should", text: "" });
  });
  it("leaves an answer about the tags alone", () => {
    for (const text of ["Use `<think>` here.", "The model writes\n```\n</think>\n```\n", "Done."]) {
      expect(splitThinking(text)).toEqual({ thinking: "", text });
    }
  });
});

describe("asides", () => {
  const message = (...parts: [string, string][]) =>
    ({
      id: "1",
      session_id: "s",
      role: "assistant",
      parts: parts.map(([type, text]) => ({ type, data: type === "text" ? { text } : { id: "c", name: "bash", input: "{}" } })),
    }) as unknown as Message;

  it("finds the talk before a step", () => {
    const m = message(["text", "Let me look."], ["tool_call", ""], ["text", "Found it."]);
    expect([...asides(m)]).toEqual([m.parts![0]]);
  });
  it("keeps answers, pictures and code", () => {
    expect(asides(message(["text", "All done."])).size).toBe(0);
    expect(asides(message(["text", "![a](C:/a.png)"], ["tool_call", ""])).size).toBe(0);
    expect(asides(message(["text", "Run\n```\nx\n```"], ["tool_call", ""])).size).toBe(0);
  });
  it("names a fold by its first line", () => {
    expect(firstLine("\n## **Look** at `a.go`\nmore")).toBe("Look at a.go");
  });
});
