import { afterEach, describe, expect, it } from "vitest";
import { attachmentsOf } from "./attach";
import { effortOf } from "./effort";
import { setUiLang } from "./i18n";
import { withoutNotes } from "./parts";
import { isPlan, planReady } from "./plan";
import { fillArguments, shellOf, slashAt } from "./slash";
import { describeStep } from "./tools";
import type { Message, ModelInfo } from "./types";
import { say } from "./ukrainian";

afterEach(() => setUiLang("en"));

const message = (role: string, ...parts: unknown[]) => ({ id: "m", session_id: "s", role, parts }) as unknown as Message;
const text = (t: string) => ({ type: "text", data: { text: t } });

describe("slash commands", () => {
  it("is one only while its name is typed", () => {
    expect(slashAt("/")).toBe("");
    expect(slashAt("/agent:Rev")).toBe("agent:rev");
    expect(slashAt("/etc/hosts is odd")).toBeNull();
    expect(slashAt("see /new")).toBeNull();
  });

  it("fills in what the command asks for and leaves other dollars", () => {
    const args = [{ id: "VERSION", title: "VERSION" }];
    expect(fillArguments("$VERSION costs $PRICE, $VERSION", args, { VERSION: "$1" })).toBe("$1 costs $PRICE, $1");
  });

  it("finds a shell command", () => {
    expect(shellOf("! npm test ")).toBe("npm test");
    expect(shellOf("hello!")).toBe("");
  });
});

describe("plan", () => {
  const plan = "<!-- KREMO_PLAN_START -->\n# Plan\n<!-- KREMO_PLAN_READY -->";
  it("waits for a decision only at the end of the chat", () => {
    expect(planReady([message("user", text("plan it")), message("assistant", text(plan))])).toBe(true);
    expect(planReady([message("assistant", text(plan)), message("user", text("change it"))])).toBe(false);
    expect(planReady([])).toBe(false);
  });
  it("shows no markers", () => {
    expect(isPlan(plan)).toBe(true);
    expect(withoutNotes(plan)).toBe("# Plan");
  });
});

describe("effort", () => {
  const model = (reasoning: unknown) => ({ id: "m", reasoning }) as unknown as ModelInfo;
  it("offers the levels of the model", () => {
    const effort = effortOf(model({ thinking: "always", effort_levels: [{ value: "low", display: "" }, { value: "high", display: "" }], default_effort_level: "low" }), undefined);
    expect(effort?.now).toBe("low");
    expect(effort?.options.map(([id]) => id)).toEqual(["low", "high"]);
  });
  it("is absent for a model that can't be told how to think", () => {
    expect(effortOf(model(undefined), undefined)).toBeNull();
    expect(effortOf(model({ thinking: "always" }), undefined)).toBeNull();
  });
});

it("gives back the files of a message that is rolled back", () => {
  const sent = message("user", text("look"), { type: "binary", data: { Path: "C:\\a\\b.png", MIMEType: "image/png", Data: "QQ==" } });
  expect(attachmentsOf(sent)).toEqual([{ file_path: "C:\\a\\b.png", file_name: "b.png", mime_type: "image/png", content: "QQ==" }]);
});

it("names a helper of the user", () => {
  expect(describeStep("agent", '{"agent":"reviewer","prompt":"Check it"}')).toEqual({ title: "Helper reviewer", detail: "Check it" });
  expect(describeStep("agent", '{"prompt":"Check it"}').title).toBe("Helper");
});

it("says the errors of rolling back in Ukrainian", () => {
  setUiLang("uk");
  expect(say("there is nothing to undo in this chat")).toBe("У цьому чаті немає чого відкочувати");
  expect(say("session is currently processing another request")).toContain("ще працює");
});
