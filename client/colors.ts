import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";

type Theme = PluginSidebarViewProps["theme"];

/** The plugin theme has no scheme flag; a light foreground means a dark theme. */
export function isDark(theme: Theme): boolean {
  const match = /^#?([0-9a-f]{6})/i.exec(theme.colors.foreground.trim());
  if (!match) return true;
  const value = parseInt(match[1], 16);
  const luminance = 0.299 * (value >> 16) + 0.587 * ((value >> 8) & 255) + 0.114 * (value & 255);
  return luminance > 128;
}

/** Convert `#RRGGBB` to `rgba(r, g, b, alpha)` so translucent strokes never dilute opaque halos. */
export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length !== 6) return hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

type Rgb = readonly [number, number, number];

function parseHex(color: string): Rgb | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const value = parseInt(match[1], 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((part) =>
    part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast: 1 looks the same, 21 is black on white. */
function contrast(left: Rgb, right: Rgb): number {
  const [a, b] = [luminance(left), luminance(right)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const toHex = (color: Rgb) => "#" + color.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("");

/** `top` painted over `bottom` at `alpha`. */
const mix = ([r, g, b]: Rgb, bottom: Rgb, alpha: number): Rgb => [
  r * alpha + bottom[0] * (1 - alpha),
  g * alpha + bottom[1] * (1 - alpha),
  b * alpha + bottom[2] * (1 - alpha),
];

/** The token closest to the sidebar's background, for marks that are cut out of what is behind them. */
export const sidebarGround = (theme: Theme) => (isDark(theme) ? theme.colors.surface0 : theme.colors.surface2);

/** The contrast small text needs to be readable, from WCAG. */
const READABLE = 4.5;

const shareCache = new Map<string, number | null>();

/** How much text color, thinned over the sidebar, gives this contrast. Null without plain hex colors to measure. */
function shareFor(theme: Theme, target: number): number | null {
  const { foreground } = theme.colors;
  const ground = sidebarGround(theme);
  const key = `${foreground} ${ground} ${target}`;
  let share = shareCache.get(key);
  if (share === undefined) {
    const text = parseHex(foreground);
    const base = parseHex(ground);
    share = text && base ? 0 : null;
    if (text && base) {
      while (share! < 0.5 && contrast(mix(text, base, share!), base) < target) share! += 0.005;
    }
    shareCache.set(key, share);
  }
  return share;
}

function fillWith(theme: Theme, target: number): string {
  const share = shareFor(theme, target);
  // An unthinned fill would hide the text on it.
  return share === null ? theme.colors.border : withAlpha(theme.colors.foreground, Number(share.toFixed(3)));
}

/**
 * Fills for rows and the controls on them. Plugins do not get the sidebar's own colors, and the
 * tokens they do get can equal its background (`surface2` in the light theme) or nearly vanish on it
 * (`border` since Paseo 0.21). So the fills are thinned text color, with the contrast the app gives
 * its own rows: `openFill` that of its selected row, `relatedFill` that of its hovered row.
 */
const openTarget = (theme: Theme) => (isDark(theme) ? 1.245 : 1.35);
export const openFill = (theme: Theme) => fillWith(theme, openTarget(theme));
export const relatedFill = (theme: Theme) => fillWith(theme, isDark(theme) ? 1.11 : 1.15);

/** The app's own neutral button fill (`surface3`), which plugins do not get: text color thinned by about as much. */
export const buttonFill = (theme: Theme) => withAlpha(theme.colors.foreground, isDark(theme) ? 0.18 : 0.12);

/** A chip without a color of its own: a ground that shows in every theme, and text to read on it. */
export function chipColors(theme: Theme): { text: string; ground: string } {
  const { foreground, foregroundMuted } = theme.colors;
  const target = 1.2;
  const share = shareFor(theme, target);
  if (share === null) return { text: foregroundMuted, ground: theme.colors.border };
  const ground = mix(parseHex(foreground)!, parseHex(sidebarGround(theme))!, share);
  return { text: readableOn(theme, foregroundMuted, ground), ground: fillWith(theme, target) };
}

const readableCache = new Map<string, string>();

/** `color`, moved toward the text color until small text in it is readable on `ground`. */
function readableOn(theme: Theme, color: string, ground: Rgb): string {
  const start = parseHex(color);
  const text = parseHex(theme.colors.foreground);
  if (!start || !text) return color;
  const key = `${color} ${theme.colors.foreground} ${ground}`;
  let readable = readableCache.get(key);
  if (readable === undefined) {
    let share = 0;
    while (share < 1 && contrast(mix(text, start, share), ground) < READABLE) share += 0.02;
    readable = share === 0 ? color : toHex(mix(text, start, Math.min(1, share)));
    readableCache.set(key, readable);
  }
  return readable;
}

/**
 * A color somebody picked, or a family's color, as text: the same hue, readable in every theme.
 * `filled`: there is a row's fill behind it. `tint`: and over that a pill in its own color, at this alpha.
 */
export function ink(theme: Theme, color: string, { filled = false, tint = 0 } = {}): string {
  const own = parseHex(color);
  const text = parseHex(theme.colors.foreground);
  const sidebar = parseHex(sidebarGround(theme));
  if (!own || !text || !sidebar) return color;
  const row = filled ? mix(text, sidebar, shareFor(theme, openTarget(theme)) ?? 0) : sidebar;
  return readableOn(theme, color, mix(own, row, tint));
}

/** Text on a button filled with `fill`: the app's own text for filled buttons, unless it is hard to read there. */
export function textOn(theme: Theme, fill: string): string {
  const { accentForeground, foreground, surface0 } = theme.colors;
  const ground = parseHex(fill);
  if (!ground) return accentForeground;
  const on = (color: string) => {
    const text = parseHex(color);
    return text ? contrast(text, ground) : 0;
  };
  if (on(accentForeground) >= READABLE) return accentForeground;
  return on(foreground) > on(surface0) ? foreground : surface0;
}
