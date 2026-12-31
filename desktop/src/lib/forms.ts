// Pure logic behind the configuration forms and the QR studio.
import { containsSecret } from "./secrets";
import type { McpConfig, ModelInfo } from "./types";

export const NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

/** Splits a command line into arguments, honouring single and double quotes. */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  let started = false;
  for (const ch of line) {
    if (quote) {
      if (ch === quote) quote = "";
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started || cur) out.push(cur);
      cur = "";
      started = false;
    } else {
      cur += ch;
    }
  }
  if (started || cur) out.push(cur);
  return out;
}

export const parseModelLines = (text: string): string[] => [
  ...new Set(
    text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
  ),
];

/** Keeps the stored details of models whose ids are kept. */
export function mergeModels(ids: string[], existing: ModelInfo[] | null | undefined): ModelInfo[] {
  return ids.map((id) => existing?.find((m) => m.id === id) ?? { id, name: id });
}

/** Puts values in place of the ${NAME} parts of an address. */
export const fillAddress = (address: string, values: Record<string, string>): string =>
  address.replace(/\$\{(\w+)\}/g, (whole, name: string) =>
    values[name]?.trim() ? encodeURIComponent(values[name].trim()).replace(/%2F/gi, "/").replace(/%3A/gi, ":") : whole,
  );

const SECRET_FLAG = /(key|token|secret|password|passwd|auth|credential)/i;

export function redactArgs(args: string[]): string[] {
  let hideNext = false;
  return args.map((a) => {
    if (hideNext) {
      hideNext = false;
      return "[redacted]";
    }
    if (a.startsWith("-") && SECRET_FLAG.test(a)) {
      const eq = a.indexOf("=");
      if (eq !== -1) return `${a.slice(0, eq)}=[redacted]`;
      hideNext = true;
      return a;
    }
    const eq = a.indexOf("=");
    if (eq !== -1 && SECRET_FLAG.test(a.slice(0, eq))) return `${a.slice(0, eq)}=[redacted]`;
    return containsSecret(a) ? "[redacted]" : redactUrl(a);
  });
}

/** Removes credentials, query and fragment from a URL; other text is kept. */
export function redactUrl(value: string): string {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  try {
    const u = new URL(value);
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return "[redacted]";
  }
}

/** The shareable part of MCP servers: no env, headers or credentials. */
export function sanitizeMcp(servers: Record<string, McpConfig>): Record<string, McpConfig> {
  const out: Record<string, McpConfig> = {};
  for (const [name, s] of Object.entries(servers)) {
    out[name] = {
      type: s.type,
      ...(s.command ? { command: s.command } : {}),
      ...(s.args?.length ? { args: redactArgs(s.args) } : {}),
      ...(s.url ? { url: redactUrl(s.url) } : {}),
    };
  }
  return out;
}

/** The largest payload that still scans reliably at error correction M. */
export const QR_MAX_BYTES = 1500;

export const utf8Length = (s: string): number => new TextEncoder().encode(s).length;

export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Splits SKILL.md into its front matter fields and body. */
export function parseSkillFile(text: string): { description: string; body: string } {
  const m = /^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { description: "", body: text };
  const d = /^description:\s*(.*)$/m.exec(m[1]);
  return { description: d?.[1].trim() ?? "", body: text.slice(m[0].length).replace(/^\s+/, "") };
}
