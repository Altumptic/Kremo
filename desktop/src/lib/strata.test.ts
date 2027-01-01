import { describe, expect, it } from "vitest";
import { STRATA, strataLimit, strataModel, strataNow, strataNumber } from "./strata";
import type { KremoConfig, Strata, StrataLevelInfo } from "./types";

const info = (level: StrataLevelInfo["level"], tokens: number, model = "strong", effort?: string): StrataLevelInfo => ({
  level,
  limits: { context_tokens: tokens, output_tokens: tokens },
  model: { provider: "p", model, reasoning_effort: effort },
  chosen: false,
});

const config = {
  providers: {
    p: {
      models: [
        { id: "light", name: "Light" },
        { id: "strong", name: "Strong", reasoning: { thinking: "toggleable", effort_levels: [{ value: "low", display: "" }, { value: "high", display: "" }] } },
      ],
    },
  },
} as unknown as KremoConfig;

describe("strata", () => {
  it("numbers the levels from the lightest", () => {
    expect(STRATA.map(strataNumber)).toEqual(["STRATA-01", "STRATA-02", "STRATA-03", "STRATA-04"]);
  });

  it("finds the level messages run at", () => {
    const strata: Strata = { level: "peak", levels: [info("base", 4000), info("peak", 32000)] };
    expect(strataNow(strata)?.limits.context_tokens).toBe(32000);
    expect(strataNow({ ...strata, level: "" })).toBeUndefined();
    expect(strataNow(null)).toBeUndefined();
  });

  it("names the model, and its effort only when it has one", () => {
    expect(strataModel(config, info("peak", 1, "strong", "high"))).toEqual({ name: "Strong", effort: "High" });
    expect(strataModel(config, info("base", 1, "light"))).toEqual({ name: "Light", effort: "" });
  });

  it("says how large a request may be", () => {
    expect(strataLimit(info("ridge", 12000))).toBe("up to 12K tokens a request");
    expect(strataLimit(info("summit", 0))).toBe("no limit of tokens");
  });
});
