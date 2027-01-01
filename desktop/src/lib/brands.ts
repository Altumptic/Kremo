// Finds the logo of a service. Names have to match whole, since a wrong logo is
// worse than none.
import type { McpOffer } from "./types";

export interface Logos {
  ai: Record<string, string>;
  services: Record<string, string>;
}

const plain = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** What is left of a server's name without the words that say it is one. */
export const bare = (name: string): string =>
  name
    .toLowerCase()
    .replace(/^@[^/]+\//, "")
    .replace(/@[\w.^~-]*$/, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !["mcp", "server", "official", "remote", "com", "app"].includes(w))
    .join("-");

/** The name a domain goes by: mcp.linear.app is linear. */
export function ownerOf(domain: string): string {
  const parts = domain.toLowerCase().split(".").filter(Boolean);
  if (parts.length < 2 || /^[\d.]+$/.test(domain)) return "";
  // In example.co.uk the name is one further to the left.
  const second = parts.length > 2 && parts[parts.length - 1].length === 2 && /^(co|com|net|org|gov|edu)$/.test(parts[parts.length - 2]);
  return parts[parts.length - (second ? 3 : 2)];
}

const hostOf = (url?: string): string => {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
};

/** Everyday words that are also the name of some company. */
const COMMON = new Set(
  "access app api automation browser bridge calendar chat cloud code data database demo docs email events example fetch files filesystem flow git graph hello help home hub image images knowledge local mail maps memory news notes office pdf planner search shell shop simple sql store task tasks terminal test time todo tools travel translate video weather web wiki".split(" "),
);

function pick(from: Record<string, string>, names: string[]): string | undefined {
  for (const name of names) {
    const key = plain(name);
    if (key.length > 1 && Object.hasOwn(from, key)) return from[key];
  }
}

const SAME = new Map(Object.entries({
  postgres: "postgresql",
  k8s: "kubernetes",
  "microsoft-learn": "microsoft",
  "chrome-devtools": "chrome",
  learn: "microsoft",
  gdrive: "google-drive",
}));

const withSame = (names: string[]): string[] => names.flatMap((n) => [SAME.get(n) ?? "", n]).filter(Boolean);

/** The names a server of the catalog may have a logo under, surest first. */
export function offerNames(o: Pick<McpOffer, "name" | "title" | "publisher" | "featured">): { owner: string[]; service: string[] } {
  const github = o.publisher?.startsWith("github.com/");
  const owner = o.publisher && !github ? ownerOf(o.publisher) : "";
  const name = bare(o.name);
  const service = [name, bare(o.title), ...(o.featured ? [name.split("-")[0]] : [])].filter((n) => !COMMON.has(n));
  return { owner: withSame([owner]), service: withSame(service) };
}

/** The same for a server that is connected, by its name and what it runs. */
export function serverNames(name: string, s?: { command?: string; args?: string[]; url?: string }): string[] {
  // The package says more than the program that runs it.
  const pack = s?.args?.find((a) => /^@?[\w.-]+(\/[\w.-]+)?(@[\w.^~-]+)?$/.test(a) && !a.startsWith("-")) ?? "";
  const scope = /^@([\w-]+)\//.exec(pack)?.[1] ?? "";
  const names = [bare(name), ownerOf(hostOf(s?.url)), bare(pack), bare(s?.command?.split(/[\\/]/).pop() ?? ""), scope];
  return withSame(names.filter((n) => n && !COMMON.has(n) && !["npx", "uvx", "docker", "node", "python"].includes(n)));
}

export const serviceLogo = (logos: Logos, names: string[]): string | undefined =>
  pick(logos.services, names) ?? pick(logos.ai, names);

/** Providers whose id is not the name of their logo. */
const MAKERS = new Map(Object.entries({
  "amazon-bedrock": "bedrock",
  "google-vertex": "vertexai",
  "google-vertex-anthropic": "vertexai",
  copilot: "githubcopilot",
  "github-copilot": "githubcopilot",
  "github-models": "github",
  moonshotai: "moonshot",
  kimi: "moonshot",
  "zai-coding-plan": "zai",
  zhipuai: "zhipu",
  togetherai: "together",
  "fireworks-ai": "fireworks",
  "io-net": "ionet",
  dashscope: "qwen",
}));

/** The logo of a provider, by its id, its name and the address it answers at. */
export function providerLogo(logos: Logos, id: string, name = "", url = ""): string | undefined {
  const key = id.toLowerCase();
  const first = key.split(/[-_.]/)[0];
  const host = hostOf(url);
  const names = [MAKERS.get(key) ?? "", key, name, key.replace(/[-_]?(cn|ai|plan|coding)\b/g, ""), MAKERS.get(first) ?? "", first, /^(localhost|127\.)/.test(host) ? "" : ownerOf(host)];
  const sure = names.filter((n) => n && !COMMON.has(n));
  return pick(logos.ai, sure) ?? pick(logos.services, sure);
}

/** An SVG as an address for a picture, where nothing in it can run. */
export const asPicture = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;
