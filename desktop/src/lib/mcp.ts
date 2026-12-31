// Pure logic behind the MCP servers page.
import type { McpConfig, McpOffer, McpTransport } from "./types";

export interface ImportedServer extends Pick<McpConfig, "command" | "args" | "url" | "env" | "headers"> {
  name: string;
  type: McpTransport;
}

/** The core expands values like a shell. Here only ${NAME} may stay one. */
export const literal = (value: string): string =>
  value.replace(/\$\{env:(\w+)\}/g, "${$1}").replace(/\\|`|\$(?!\{\w+\})/g, "\\$&");

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const texts = (v: unknown): Record<string, string> | undefined =>
  isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, literal(String(x))])) : undefined;

/** Makes a name the core accepts. */
export const safeName = (name: string): string =>
  name.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^[-_]+|-+$/g, "").slice(0, 60);

function one(title: string, v: unknown): ImportedServer | null {
  if (!isObj(v)) return null;
  const name = safeName(title) || "server";
  const url = v.url ?? v.serverUrl ?? v.httpUrl;
  if (typeof url === "string" && /^https?:\/\//.test(url)) {
    const sse = v.type === "sse" || v.transport === "sse" || (!v.type && !v.transport && /\/sse\/?$/.test(url));
    return { name, type: sse ? "sse" : "http", url: literal(url), headers: texts(v.headers) };
  }
  // OpenCode writes the command and its arguments as one list.
  const line = Array.isArray(v.command) ? v.command.map(String) : typeof v.command === "string" ? [v.command, ...(Array.isArray(v.args) ? v.args.map(String) : [])] : [];
  if (!line[0]) return null;
  return { name, type: "stdio", command: line[0], args: line.slice(1).map(literal), env: texts(v.env ?? v.environment) };
}

/**
 * Reads the servers out of the settings of Claude, Cursor, VS Code, OpenCode
 * and others, whole or a piece of them.
 */
export function importServers(text: string): ImportedServer[] {
  // Such files may have comments and commas at the end of a list.
  const clean = text
    .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, quoted?: string) => quoted ?? "")
    .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (_, quoted?: string, end?: string) => quoted ?? end ?? "")
    .trim()
    .replace(/,$/, "");
  let data: unknown;
  for (const candidate of [clean, `{${clean}}`]) {
    try {
      data = JSON.parse(candidate);
      break;
    } catch {
      // The next form.
    }
  }
  if (!isObj(data)) return [];
  const servers = data.mcpServers ?? data.servers ?? (isObj(data.mcp) ? (data.mcp.servers ?? data.mcp) : data);
  if (!isObj(servers)) return [];
  if (typeof servers.command === "string" || typeof servers.url === "string") {
    const alone = one(typeof servers.name === "string" ? servers.name : "server", servers);
    return alone ? [alone] : [];
  }
  return Object.entries(servers).flatMap(([name, v]) => one(name, v) ?? []);
}

/** Lines of NAME=value, or undefined when there are none. */
export function parsePairs(text: string, sep: "=" | ":"): Record<string, string> | undefined {
  const pairs = text.split("\n").flatMap((line): [string, string][] => {
    const at = line.indexOf(sep);
    return at > 0 && line.slice(0, at).trim() ? [[line.slice(0, at).trim(), line.slice(at + 1).trim()]] : [];
  });
  return pairs.length ? Object.fromEntries(pairs) : undefined;
}

/** A name nobody has yet. */
export function freeName(name: string, taken: string[]): string {
  let free = name;
  for (let n = 2; taken.includes(free); n++) free = `${name}-${n}`;
  return free;
}

export type Access = "open" | "key" | "sign-in";
export const accessOf = (s: McpOffer): Access =>
  s.sign_in ? "sign-in" : s.inputs?.some((i) => i.required && !i.default) ? "key" : "open";

/** What will run or be asked, in one line. */
export const lineOf = (s: Pick<McpOffer, "command" | "args" | "url">): string =>
  s.url || [s.command, ...(s.args ?? [])].map((a) => (a && /\s/.test(a) ? `"${a}"` : a)).join(" ");

const SIDE = 9;
/** A small mirrored pattern that is always the same for a name: rows of cells. */
export function patternOf(name: string): string[] {
  let h = 2166136261;
  const next = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 2 ** 32;
  };
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  const half = Math.ceil(SIDE / 2);
  const cells = Array.from({ length: half }, () => Array.from({ length: half }, () => "."));
  for (let y = 0; y < half; y++) {
    for (let x = y; x < half; x++) {
      // Fuller towards the middle, so every pattern reads as one figure.
      const near = (x + y) / (2 * half - 2);
      const c = next() < 0.12 + near * 0.75 ? (next() < 0.7 ? "r" : "w") : ".";
      cells[y][x] = c;
      cells[x][y] = c;
    }
  }
  cells[half - 1][half - 1] = "r";
  const mirror = <T,>(row: T[]) => [...row, ...row.slice(0, -1).reverse()];
  return mirror(cells).map((row) => mirror(row).join(""));
}
