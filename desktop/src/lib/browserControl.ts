// Lets the agent drive the chosen browser, through an MCP server made by the
// browser's own vendor.
import type { UserBrowser } from "./bridge";
import type { McpConfig } from "./types";

export const BROWSER_MCP = "browser";

/** How to start the server for a browser, or null when nothing drives it. */
export function browserServer(b: UserBrowser | null): { command: string; args: string[] } | null {
  switch (b?.kind) {
    case "chromium":
      return {
        command: "npx",
        args: ["-y", "chrome-devtools-mcp@1", "--no-usage-statistics", "--no-performance-crux", "--executablePath", b.path],
      };
    case "firefox":
      return { command: "npx", args: ["-y", "@mozilla/firefox-mcp@latest", "--firefox-path", b.path] };
    default:
      // Tor Browser would lose what protects its user.
      return null;
  }
}

/** Whether a server in the config is the one made here. */
export const isBrowserServer = (server: McpConfig | undefined) =>
  Boolean(server?.args?.some((a) => /^(chrome-devtools-mcp|@mozilla\/firefox-mcp)@/.test(a)));
