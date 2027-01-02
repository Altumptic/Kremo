import { describe, expect, it } from "vitest";
import { setUiLang } from "./i18n";
import { ago, baseName } from "./time";

describe("ago", () => {
  it("reads seconds and milliseconds alike", () => {
    const now = 1_800_000_000_000;
    expect(ago(undefined, now)).toBe("");
    expect(ago(now, now)).toBe("now");
    expect(ago(now / 1000 - 300, now)).toBe("5m");
    expect(ago(now - 3 * 3_600_000, now)).toBe("3h");
    expect(ago(now / 1000 - 12 * 86_400, now)).toBe("12d");
  });

  it("follows the interface language", () => {
    const now = 1_800_000_000_000;
    setUiLang("uk");
    expect(ago(now / 1000 - 300, now)).toBe("5 хв");
    setUiLang("en");
  });
});

describe("baseName", () => {
  it("handles both separators and roots", () => {
    expect(baseName("D:\\Work\\iskro\\")).toBe("iskro");
    expect(baseName("/home/me/app")).toBe("app");
    expect(baseName("/")).toBe("/");
  });
});
