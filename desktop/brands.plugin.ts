// Builds the logos of services into one module that the app loads when a page
// needs it: virtual:brands. Nothing is fetched from the network.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

const ID = "virtual:brands";
const require = createRequire(import.meta.url);

interface IconSet {
  width?: number;
  height?: number;
  icons: Record<string, { body: string; width?: number; height?: number }>;
}

/** Longer drawings are photographs of a logo, not worth their weight. */
const MAX = 24_000;
/** A wordmark is too wide to read in a square. */
const WIDE = 1.5;

export const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

function iconify(name: string): Map<string, string> {
  const set: IconSet = JSON.parse(readFileSync(require.resolve(`@iconify-json/${name}/icons.json`), "utf8"));
  const out = new Map<string, string>();
  for (const [key, icon] of Object.entries(set.icons)) {
    const w = icon.width ?? set.width ?? 24;
    const h = icon.height ?? set.height ?? 24;
    if (icon.body.length > MAX || w / h > WIDE || h / w > WIDE) continue;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${icon.body}</svg>`;
    // The mark called slack-icon is the one for slack.
    if (key.endsWith("-icon")) out.set(slug(key.slice(0, -5)), svg);
    else if (!out.has(slug(key))) out.set(slug(key), svg);
  }
  return out;
}

function ai(): Map<string, string> {
  const dir = join(dirname(require.resolve("@lobehub/icons-static-svg/package.json")), "icons");
  const out = new Map<string, string>();
  for (const file of readdirSync(dir)) {
    const name = file.replace(/\.svg$/, "");
    if (/-(text|text-cn|brand|brand-color|combine)$/.test(name)) continue;
    const svg = readFileSync(join(dir, file), "utf8").trim();
    if (svg.length > MAX) continue;
    if (name.endsWith("-color")) out.set(slug(name.slice(0, -6)), svg);
    else if (!out.has(slug(name))) out.set(slug(name), svg);
  }
  return out;
}

export function brands(): { ai: Record<string, string>; services: Record<string, string> } {
  const services = new Map([...iconify("simple-icons"), ...iconify("logos")]);
  return { ai: Object.fromEntries(ai()), services: Object.fromEntries(services) };
}

export function brandsPlugin(): Plugin {
  return {
    name: "kremo-brands",
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load(id) {
      if (id !== `\0${ID}`) return;
      const { ai, services } = brands();
      // Parsing a string is several times faster than an object of this size.
      const data = (v: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(v))})`;
      return `export const ai = ${data(ai)};\nexport const services = ${data(services)};`;
    },
  };
}
