import { describe, expect, it } from "vitest";
import { changesModel } from "./parts";
import type { Message } from "./types";

const reply = (provider: string, model: string): Message => ({ role: "assistant", provider, model }) as Message;

describe("changesModel", () => {
  it("is true where another model goes on with the work", () => {
    expect(changesModel(reply("deepseek", "v4"), reply("anthropic", "opus"))).toBe(true);
    expect(changesModel(reply("router", "opus"), reply("anthropic", "opus"))).toBe(true);
  });

  it("is false for the same model, a question, and a reply without a model", () => {
    expect(changesModel(reply("anthropic", "opus"), reply("anthropic", "opus"))).toBe(false);
    expect(changesModel({ role: "user" } as Message, reply("anthropic", "opus"))).toBe(false);
    expect(changesModel(undefined, reply("anthropic", "opus"))).toBe(false);
    expect(changesModel({ role: "assistant" } as Message, reply("anthropic", "opus"))).toBe(false);
  });
});
