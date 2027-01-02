import React from "react";
import { FOX_CREAM, FOX_FIRE, FOX_PARTS } from "../lib/fox";
import { useSettings } from "../lib/settings";
import type { Prefs } from "../lib/storage";

/** The fox on the grid of 512 that the logo is drawn on. */
const Parts: React.FC<{ colors?: Record<string, string> }> = ({ colors }) => (
  <g transform="translate(0 -2)" strokeWidth="24" strokeLinejoin="round">
    {FOX_PARTS.map(([path, color]) => {
      const paint = colors?.[color] ?? "currentColor";
      return <path key={path} d={path} fill={paint} stroke={paint} />;
    })}
  </g>
);

const Cut: React.FC<{ size: number; className: string; colors?: Record<string, string> }> = ({ size, className, colors }) => (
  <svg className={className} width={(size * 412) / 390} height={size} viewBox="50 62 412 390" aria-hidden="true">
    <Parts colors={colors} />
  </svg>
);

/** The fox's outline, in the color of the text around it. */
export const FoxMark: React.FC<{ size?: number }> = ({ size = 17 }) => <Cut size={size} className="fox-mark" />;

/** The fox without a tile. */
export const FoxFace: React.FC<{ size: number }> = ({ size }) => <Cut size={size} className="fox-face" colors={FOX_FIRE} />;

/** The icons that come with the app: the tile, then the fox. */
const ICONS: Record<Prefs["icon"], [string, Record<string, string>]> = {
  dark: ["#0f0f10", FOX_FIRE],
  light: ["#f2eee8", FOX_FIRE],
  red: ["#c8202f", FOX_CREAM],
};

/** The icon of the app: the one the user chose, unless name asks for another. */
export const AppIcon: React.FC<{ size: number; name?: Prefs["icon"] }> = ({ size, name }) => {
  const { icon } = useSettings();
  const [tile, colors] = ICONS[name ?? icon];
  return (
    <svg className="app-icon" width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" rx="116" fill={tile} />
      <Parts colors={colors} />
    </svg>
  );
};
