// Searching the providers to choose from.
import type { CatalogProvider } from "./types";

/** The models people know a provider by, when its name does not say so. */
const FAMILIES: [string, string][] = [
  ["alibaba", "Qwen"],
  ["moonshot", "Kimi"],
  ["zai", "GLM"],
  ["zhipu", "GLM"],
  ["xai", "Grok"],
  ["anthropic", "Claude"],
  ["openai", "GPT"],
];

export const family = (id: string) => FAMILIES.find(([start]) => id.startsWith(start))?.[1] ?? "";

export interface Match {
  provider: CatalogProvider;
  /** The models that match, when the provider itself does not. */
  models: string[];
}

/** Providers by name first, then those that have a model by that name. */
export function catalogMatches(list: CatalogProvider[], query: string): Match[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return list.map((provider) => ({ provider, models: [] }));
  const byName: Match[] = [];
  const byModel: Match[] = [];
  for (const provider of list) {
    if (`${provider.name} ${provider.id} ${family(provider.id)}`.toLowerCase().includes(wanted)) {
      byName.push({ provider, models: [] });
      continue;
    }
    const models = (provider.models ?? []).filter((m) => m.toLowerCase().includes(wanted));
    if (models.length) byModel.push({ provider, models });
  }
  byModel.sort((a, b) => b.models.length - a.models.length);
  return [...byName, ...byModel];
}
