import type { KremoConfig } from "./types";

/** What people call a model, or its id where the provider gives no name. */
export function modelName(config: KremoConfig | null | undefined, provider: string | undefined, id: string): string {
  const models = provider ? config?.providers?.[provider]?.models : undefined;
  return models?.find((m) => m.id === id)?.name || id;
}
