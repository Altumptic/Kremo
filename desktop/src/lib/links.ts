// Opens web pages and files where the user wants them: the side panel, or a
// program of their own.
import { openInBrowser, revealFile } from "./bridge";
import { settings } from "./settings";

const EVENT = "kremo-open-page";
const FILE_EVENT = "kremo-open-file";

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

/** A file by its full path, and the line to show. */
export interface OpenFile {
  path: string;
  line: number;
}

/** Opens a file in the side panel. Where there is none, its folder opens. */
export async function openFile(path: string, line = 0): Promise<void> {
  const taken = !window.dispatchEvent(new CustomEvent<OpenFile>(FILE_EVENT, { detail: { path, line }, cancelable: true }));
  if (!taken) await revealFile(path);
}

/** The side panel says here that it opens files. */
export function onOpenFile(fn: (file: OpenFile) => void): () => void {
  const listener = (e: Event) => {
    e.preventDefault();
    fn((e as CustomEvent<OpenFile>).detail);
  };
  window.addEventListener(FILE_EVENT, listener);
  return () => window.removeEventListener(FILE_EVENT, listener);
}
