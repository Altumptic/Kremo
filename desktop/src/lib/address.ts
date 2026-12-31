// Tells an address from a file name in the side panel's one field.

const SCHEME = /^[a-z][a-z\d+.-]*:/i;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i;
const HOST = /^([a-z\d-]+\.)+[a-z]{2,}(:\d+)?([/?#]|$)/i;
/** Endings a file is likelier to have than a site. */
const FILE = /\.(c|cc|cpp|cs|css|go|h|hpp|html|java|js|json|jsx|kt|lock|log|md|mod|php|pl|png|py|rb|rs|sh|sql|sum|svg|swift|toml|ts|tsx|txt|vue|xml|yaml|yml|zig)$/i;

/** The full web address in text, or null when it is not one. */
export function asAddress(text: string): string | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  let url = "";
  if (/^https?:\/\//i.test(t)) url = t;
  else if (LOCAL.test(t)) url = `http://${t}`;
  else if (SCHEME.test(t)) return null;
  else if (HOST.test(t) && !FILE.test(t)) url = `https://${t}`;
  try {
    return url ? new URL(url).href : null;
  } catch {
    return null;
  }
}

/** What the browser's own field opens: an address, or a web search. */
export const toAddress = (text: string): string =>
  asAddress(text) ?? `https://duckduckgo.com/?q=${encodeURIComponent(text.trim())}`;
