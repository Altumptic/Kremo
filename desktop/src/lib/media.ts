// Files of this computer in what Kemchyk writes: which paths are meant, and
// which of them are pictures, videos and sound to show right in the chat.

const IMAGE = "png|apng|jpe?g|jfif|gif|webp|avif|bmp|ico|svg";
const VIDEO = "mp4|m4v|mov|webm|mkv|ogv";
const AUDIO = "mp3|wav|ogg|oga|opus|m4a|aac|flac|weba";
const MEDIA = `${IMAGE}|${VIDEO}|${AUDIO}`;
const MEDIA_END = new RegExp(`\\.(?:${MEDIA})$`, "i");

export const isMedia = (path: string): boolean => MEDIA_END.test(path);

const FULL = /^(?:[a-z]:[\\/]|~[\\/]|\/(?!\/))/i;
/** Starts at a drive, the home folder or the root. */
export const isFullPath = (path: string): boolean => FULL.test(path);

export interface FileRef {
  path: string;
  /** Zero when none is named. */
  line: number;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Reads the address of a link as a file of this computer: a path, relative or
 * full, or a file: address. null for anything else, and for a network share.
 */
export function fileRef(href: string): FileRef | null {
  let path = decoded(href.trim());
  const file = /^file:(\/\/(?:localhost)?(?=\/))?/i.exec(path);
  if (file) path = path.slice(file[0].length);
  else if (/^[a-z][a-z\d+.-]+:/i.test(path)) return null;
  if (!path || path.startsWith("#") || /^[\\/]{2}/.test(path)) return null;
  if (/^\/[a-z]:/i.test(path)) path = path.slice(1);
  let line = 0;
  const at = /(?:#L|:)(\d+)(?:[:-]L?\d+)*$/i.exec(path);
  if (at && at.index > 1) {
    line = Number(at[1]);
    path = path.slice(0, at.index);
  }
  return { path, line };
}

/** Whether a piece of code in a text reads like the path of a file. */
export function looksLikeFile(code: string): boolean {
  if (code.length > 400 || /[\n`"<>|*?{}]/.test(code) || /^[a-z][a-z\d+.-]+:\/\//i.test(code)) return false;
  const ref = fileRef(code);
  if (!ref) return false;
  if (isFullPath(ref.path)) return true;
  // Without a folder, only a name with a short ending is worth asking about.
  return !/[\s(),;=]/.test(ref.path) && /[\w)-]\.[a-z\d]{1,5}$/i.test(ref.path);
}

/** Splits a text into what is code and what is not. Odd parts are code. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
/** A link or a picture with a full path or a file: address in it. */
const LOCAL_LINK = /(!?\[[^\]\n]*\])\(\s*<?((?:file:\/|[a-z]:[\\/]|~[\\/]|\/(?!\/))[^()\n<>]*(?:\([^()\n]*\)[^()\n<>]*)*)>?\s*\)/gi;

/**
 * Markdown takes a path with spaces for plain text, and drops some of its
 * backslashes. This writes such links so that it reads them.
 */
export function readableLinks(text: string): string {
  return text
    .split(CODE)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(LOCAL_LINK, (_, name: string, path: string) => {
            const bare = path.replace(/\s+"[^"]*"\s*$/, "").trim();
            return `${name}(<${bare.replace(/\\/g, "/")}>)`;
          }),
    )
    .join("");
}

const SHOWN = 6;
const NAMED = new RegExp(
  // In quotes or code marks a path may have spaces.
  "[`\"«]((?:[a-z]:[\\\\/]|~[\\\\/]|/(?!/))[^`\"»\\n<>|*?]*?\\.(?:" + MEDIA + "))[`\"»]" +
    "|(?<![\\w:/\\\\.])((?:[a-z]:[\\\\/]|~[\\\\/]|/(?!/))[^\\s`\"'«»<>|*?()\\[\\]]+\\.(?:" + MEDIA + "))(?![\\w/\\\\])",
  "gi",
);

/**
 * Pictures, videos and sound that a text names by their full path without
 * showing them. A model often only says where it saved a picture.
 */
export function namedMedia(text: string): string[] {
  const readable = readableLinks(text.replace(/```[\s\S]*?(?:```|$)/g, ""));
  const key = (path: string) => path.replace(/\\/g, "/").toLowerCase();
  const seen = new Set<string>();
  for (const [, href] of readable.matchAll(/!\[[^\]\n]*\]\(<?([^>)\n]+)/g)) {
    const ref = fileRef(href);
    if (ref) seen.add(key(ref.path));
  }
  const out: string[] = [];
  const add = (path: string) => {
    if (seen.has(key(path)) || out.length >= SHOWN) return;
    seen.add(key(path));
    out.push(path);
  };
  const rest = readable.replace(/!?\[[^\]\n]*\]\(<?([^>)\n]+)>?\)/g, (_, href: string) => {
    const ref = fileRef(href);
    if (ref && isFullPath(ref.path) && isMedia(ref.path)) add(ref.path);
    return " ";
  });
  for (const m of rest.matchAll(NAMED)) add(m[1] ?? m[2]);
  return out;
}

/** "1.4 MB". */
export function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  for (const unit of ["KB", "MB", "GB"]) {
    bytes /= 1000;
    if (bytes < 999.5 || unit === "GB") return `${bytes < 9.95 ? bytes.toFixed(1) : bytes.toFixed(0)} ${unit}`;
  }
  return "";
}
