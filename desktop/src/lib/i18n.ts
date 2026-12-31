// Interface text in two languages, side by side where it is used.
export type UiLang = "en" | "uk";

let lang: UiLang = "en";

export const uiLang = (): UiLang => lang;

export function setUiLang(next: UiLang) {
  lang = next;
}

/** Picks the text for the interface language. Read it while rendering. */
export const tr = (en: string, uk: string): string => (lang === "uk" ? uk : en);

/** The agent's name. The product around it is Kremo in both languages. */
export const agentName = (): string => tr("Kemchyk", "Кемчик");
