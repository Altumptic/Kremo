import { describe, expect, it } from "vitest";
import { brands } from "../../brands.plugin";
import { bare, offerNames, ownerOf, providerLogo, serverNames, serviceLogo } from "./brands";

const logos = brands();
const offer = (name: string, title: string, publisher: string, featured = false) => {
  const n = offerNames({ name, title, publisher, featured });
  return serviceLogo(logos, n.owner) ?? serviceLogo(logos, n.service);
};

describe("logos", () => {
  it("names the owner of a domain", () => {
    expect(ownerOf("mcp.linear.app")).toBe("linear");
    expect(ownerOf("api.shop.co.uk")).toBe("shop");
    expect(ownerOf("127.0.0.1")).toBe("");
    expect(ownerOf("localhost")).toBe("");
  });

  it("strips a name of what every server is called", () => {
    expect(bare("@notionhq/notion-mcp-server@1.2.0")).toBe("notion");
    expect(bare("mcp-server-sqlite")).toBe("sqlite");
  });

  it("finds services of the catalog", () => {
    for (const [name, title, publisher] of [
      ["github", "GitHub", "github.com"],
      ["linear", "Linear", "linear.app"],
      ["notion", "Notion", "notion.com"],
      ["microsoft-learn", "Microsoft Learn", "microsoft.com"],
      ["chrome-devtools", "Chrome DevTools", "google.com"],
      ["filesystem", "Filesystem", "modelcontextprotocol.io"],
      ["postgres", "Postgres", "github.com/somebody"],
      ["slack", "Slack", "github.com/somebody"],
    ]) {
      expect(offer(name, title, publisher, true), name).toContain("<svg");
    }
  });

  it("does not guess", () => {
    expect(offer("weather", "Weather", "github.com/somebody")).toBeUndefined();
    expect(offer("github-audit", "GitHub Audit", "agentdiet.dev")).toBeUndefined();
    expect(offer("constructor", "toString", "github.com/somebody")).toBeUndefined();
  });

  it("knows a connected server by what it runs", () => {
    expect(serviceLogo(logos, serverNames("my-notes", { command: "npx", args: ["-y", "@notionhq/notion-mcp-server"] }))).toContain("<svg");
    expect(serviceLogo(logos, serverNames("work", { url: "https://mcp.sentry.dev/mcp" }))).toContain("<svg");
    expect(serviceLogo(logos, serverNames("mine", { command: "C:\\tools\\mine.exe" }))).toBeUndefined();
  });

  it("finds makers of models", () => {
    for (const id of ["openai", "anthropic", "deepseek", "gemini", "openrouter", "ollama", "amazon-bedrock", "groq", "mistral", "xai", "copilot", "moonshotai-cn", "lmstudio", "azure", "huggingface", "cerebras"]) {
      expect(providerLogo(logos, id), id).toContain("<svg");
    }
    expect(providerLogo(logos, "my-own-thing", "My thing", "http://localhost:1234/v1")).toBeUndefined();
  });
});
