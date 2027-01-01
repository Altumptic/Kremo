import React from "react";
import { useSettings } from "../lib/settings";
import type { Prefs } from "../lib/storage";

// The same path as in brand/icon. Eyes and diamonds are holes.
const LOGO_GHOST =
  "M208 828V572C208 329 331 160 512 160C578 160 624 172 668 196L768 308C800 396 816 480 816 572V828ZM380 444a42 62 0 1 0 84 0a42 62 0 1 0 -84 0ZM560 444a42 62 0 1 0 84 0a42 62 0 1 0 -84 0ZM392 704l36 36l-36 36l-36 -36ZM512 704l36 36l-36 36l-36 -36ZM632 704l36 36l-36 36l-36 -36Z";

/** The mascot's outline with its eyes cut out, in the color of the text around it. */
export const KemchykMark: React.FC<{ size?: number }> = ({ size = 18 }) => (
  <svg
    className="kemchyk-mark"
    width={(size * 40) / 48}
    height={size}
    viewBox="0 0 40 48"
    fill="currentColor"
    fillRule="evenodd"
    aria-hidden="true"
  >
    <path d="M20 0C11.5 0 6 8 5.4 17c-.2 3.2.8 5 .8 7.6C6.2 28.5 2.8 29 1.7 33 .4 35.8 0 38.3 0 41c2.6 4.4 10.4 7 20 7s17.4-2.6 20-7c0-2.7-.4-5.2-1.7-8-1.1-4-4.5-4.5-4.5-8.4 0-2.6 1-4.4.8-7.6C34 8 28.5 0 20 0ZM13.3 11.6c1.9 0 3.2 2.3 3.2 5s-1.3 4.7-3.2 4.7-3.3-2-3.3-4.7 1.4-5 3.3-5Zm13.4 0c1.9 0 3.3 2.3 3.3 5s-1.4 4.7-3.3 4.7-3.2-2-3.2-4.7 1.3-5 3.2-5Z" />
  </svg>
);

/** The colors of the icons that come with the app: the tile, then the ghost. */
const ICON_COLORS: Record<Prefs["icon"], [string, string]> = {
  dark: ["#0f0f10", "#f2eee8"],
  light: ["#f2eee8", "#0f0f10"],
  red: ["#c8202f", "#f2eee8"],
};

/** The icon of the app: the one the user chose, unless name asks for another. */
export const AppIcon: React.FC<{ size: number; name?: Prefs["icon"] }> = ({ size, name }) => {
  const { icon } = useSettings();
  const [tile, ghost] = ICON_COLORS[name ?? icon];
  return (
    <svg className="app-icon" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
      <rect width="1024" height="1024" rx="232" fill={tile} />
      <path d={LOGO_GHOST} fill={ghost} fillRule="evenodd" />
    </svg>
  );
};
