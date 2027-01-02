import { describe, expect, it } from "vitest";
import {
  decodeBase64Utf8,
  fillAddress,
  mergeModels,
  parseSkillFile,
  redactArgs,
  sanitizeMcp,
  splitArgs,
} from "./forms";
import { finishError, indexToolResults, messageText, toolSummary, visibleMessages } from "./parts";
import { emptyAnswer, isAnswered, toggleChoice, toResponse } from "./questions";
import type { Message } from "./types";

describe("message parts", () => {
  const call: Message = {
    id: "1",
    session_id: "s",
    role: "assistant",
    parts: [
      { type: "text", data: { text: "Привіт" } },
      { type: "text", data: { text: "secret", hidden: true } },
      { type: "tool_call", data: { id: "c1", name: "bash", input: '{"command":"ls"}' } },
    ],
  };
  const result: Message = {
    id: "2",
    session_id: "s",
    role: "tool",
    parts: [{ type: "tool_result", data: { tool_call_id: "c1", content: "ok", is_error: false } }],
  };

  it("reads text, joins results to calls and hides matched tool messages", () => {
    expect(messageText(call)).toBe("Привіт");
    expect(indexToolResults([call, result]).get("c1")).toEqual({ content: "ok", isError: false, metadata: "", image: "" });
    expect(visibleMessages([call, result]).map((m) => m.id)).toEqual(["1"]);
    expect(visibleMessages([result]).map((m) => m.id)).toEqual(["2"]);
  });

  it("tolerates null parts and reports error finishes", () => {
    expect(messageText({ ...call, parts: null })).toBe("");
    expect(finishError({ ...call, parts: [{ type: "finish", data: { reason: "error", message: "x" } }] })).toBe("x");
    expect(finishError(call)).toBe("");
  });

  it("summarizes tool input, also while it streams", () => {
    expect(toolSummary('{"command":"go test"}')).toBe("go test");
    expect(toolSummary('{"comm')).toBe('{"comm');
  });
});

describe("forms", () => {
  it("splits quoted arguments", () => {
    expect(splitArgs(`-y pkg "C:\\My Files" ''`)).toEqual(["-y", "pkg", "C:\\My Files", ""]);
  });

  it("keeps stored model details", () => {
    expect(mergeModels(["a", "b"], [{ id: "a", context_window: 5 }])).toEqual([
      { id: "a", context_window: 5 },
      { id: "b", name: "b" },
    ]);
  });

  it("fills in an address", () => {
    const address = "https://${HOST}/accounts/${ID}/v1";
    expect(fillAddress(address, { HOST: "a.example:8080", ID: " x y " })).toBe("https://a.example:8080/accounts/x%20y/v1");
    expect(fillAddress(address, { ID: "1" })).toContain("${HOST}");
  });

  it("strips credentials from exported MCP servers", () => {
    expect(redactArgs(["--api-key", "abc", "--token=xyz", "TOKEN=1", "-y"])).toEqual([
      "--api-key",
      "[redacted]",
      "--token=[redacted]",
      "TOKEN=[redacted]",
      "-y",
    ]);
    expect(
      sanitizeMcp({
        a: { type: "http", url: "https://u:p@host/mcp?key=1", headers: { A: "b" }, env: { B: "c" } },
      }),
    ).toEqual({ a: { type: "http", url: "https://host/mcp" } });
  });

  it("reads SKILL.md files with non-Latin text", () => {
    const b64 = Buffer.from("---\nname: a\ndescription: Опис\n---\n\n# Тіло\n").toString("base64");
    expect(parseSkillFile(decodeBase64Utf8(b64))).toEqual({ description: "Опис", body: "# Тіло\n" });
  });
});

describe("questions", () => {
  const single = { id: "q", type: "single_choice", question: "?" };
  const multi = { id: "m", type: "multi_choice", question: "?" };
  const yesNo = { id: "y", type: "yes_no", question: "?" };

  it("builds the answer shape the core expects", () => {
    expect(toResponse(yesNo, { ...emptyAnswer(), yes: false })).toEqual({ request_id: "y", yes: false });
    const a = toggleChoice(multi, toggleChoice(multi, emptyAnswer(), "1"), "2");
    expect(toResponse(multi, a)).toEqual({ request_id: "m", selected_ids: ["1", "2"] });
    expect(toggleChoice(single, { selected: ["1"], text: "x" }, "2")).toEqual({ selected: ["2"], text: "" });
  });

  it("requires an answer", () => {
    expect(isAnswered(yesNo, emptyAnswer())).toBe(false);
    expect(isAnswered(single, { selected: [], text: "other" })).toBe(true);
  });
});
