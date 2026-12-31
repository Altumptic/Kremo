import { tr } from "./i18n";

/** A compact age such as "5m", "3h" or "12d". Accepts Unix seconds or ms. */
export function ago(stamp: number | undefined, now = Date.now()): string {
  if (!stamp) return "";
  const ms = stamp > 1e12 ? stamp : stamp * 1000;
  const minutes = Math.max(0, Math.floor((now - ms) / 60_000));
  if (minutes < 1) return tr("now", "зараз");
  if (minutes < 60) return `${minutes}${tr("m", " хв")}`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}${tr("h", " год")}`;
  return `${Math.floor(minutes / 60 / 24)}${tr("d", " дн")}`;
}

/** The last segment of a Windows or POSIX path. */
export const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
