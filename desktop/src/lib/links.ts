// Opens web pages where the user wants them: the side panel, or a browser.
import { openInBrowser } from "./bridge";
import { settings } from "./settings";

const EVENT = "kremo-open-page";

export const isWebPage = (url: string) => /^https?:\/\//i.test(url);

/** Opens a link of a chat. The widget has no side panel to open it in. */
export async function openLink(url: string): Promise<void> {
  if (settings().links === "browser") return openInBrowser(url);
  const taken = !window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: url, cancelable: true }));
  if (!taken) await openInBrowser(url);
}

/** The side panel says here that it opens pages. */
export function onOpenPage(fn: (url: string) => void): () => void {
  const listener = (e: Event) => {
    e.preventDefault();
    fn((e as CustomEvent<string>).detail);
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
