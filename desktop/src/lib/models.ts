import type { KremoConfig } from "./types";

/** What people call a model, or its id where the provider gives no name. */
export function modelName(config: KremoConfig | null | undefined, provider: string | undefined, id: string): string {
  const models = provider ? config?.providers?.[provider]?.models : undefined;
  return models?.find((m) => m.id === id)?.name || id;
}

export const hiddenModels = (config: KremoConfig | null | undefined): Set<string> =>
  new Set(config?.options?.hidden_models ?? []);

/** The list after some models of a provider were hidden or brought back. */
export function withHidden(now: string[], provider: string, models: string[], hide: boolean): string[] {
  const ids = new Set(models.map((m) => `${provider}/${m}`));
  const rest = now.filter((id) => !ids.has(id));
  return hide ? [...rest, ...ids] : rest;
}
