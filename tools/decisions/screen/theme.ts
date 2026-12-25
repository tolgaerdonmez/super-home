// The theme T3 Code shows on this Mac, as CSS variables. Looked up on every call, so the page follows a change.
// First what the user picked in the window (t3-window.ts), else the default in T3 Code's settings file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import builtIn from "./built-in-themes.json";
import { windowTheme } from "./t3-window.ts";

type Appearance = "light" | "dark";
type Colors = Record<string, string>;
type ThemeFile = { id?: string; appearance: Appearance; canvas?: string; accent?: string; colors?: Colors; variants?: Partial<Record<Appearance, Colors>> };

/** T3 Code's stock theme. Like built-in-themes.json, copied from its source: these colours are in no file on disk. */
const STOCK: Record<Appearance, Colors> = {
  light: { canvas: "#fcfcfc", text: "#27272a", accent: "#1b4ed8", messageAction: "#1b4ed8", warningForeground: "#bb4d00", errorForeground: "#c10007" },
  dark: { canvas: "#000000", text: "#f5f5f5", accent: "#346bf1", messageAction: "#346bf1", warningForeground: "#ffb900", errorForeground: "#ff6467" },
};
const COLOR = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|oklch|oklab)\([\d\s.,%/a-z-]+\))$/i;

function read(file: string): any {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

function variables(theme: ThemeFile | null, appearance: Appearance): string {
  // A theme made for one appearance keeps its colours in both.
  const variant = theme && theme.appearance !== appearance ? theme.variants?.[appearance] : undefined;
  const own = theme ? variant ?? { canvas: theme.canvas, accent: theme.accent, ...theme.colors } : {};
  const shown = theme && !variant ? theme.appearance : appearance;
  const given = Object.fromEntries(Object.entries(own).filter(([, v]) => typeof v === "string" && COLOR.test(v))) as Colors;
  const { messageAction, ...base } = STOCK[shown];
  const c: Colors = { ...base, ...(theme ? {} : { messageAction: messageAction! }), ...given };
  const mix = (canvas: number) => `color-mix(in srgb, ${c.canvas} ${canvas}%, ${c.text})`;
  // T3 Code turns the accent into its button colour the same way (createVividThemeColors).
  const lift = shown === "dark" ? "+ 0.06" : "- 0.02";
  const primary = c.messageAction ?? `oklch(from ${c.accent} clamp(0.35, calc(l ${lift}), 0.85) max(calc(c * 0.9), 0.06) calc(h + 50))`;
  const all: Colors = {
    background: c.canvas!, foreground: c.text!, muted: c.mutedForeground ?? mix(35),
    border: c.border ?? mix(88), input: c.input ?? mix(82), ring: c.focus ?? c.accent!,
    card: c.surface ?? mix(96), popover: c.surfaceOverlay ?? mix(94),
    bubble: c.messageSurface ?? mix(90), "bubble-text": c.messageForeground ?? c.text!,
    sidebar: c.sidebar ?? mix(98), "sidebar-text": c.sidebarForeground ?? c.text!, "sidebar-muted": c.sidebarMutedForeground ?? c.mutedForeground ?? mix(35),
    "sidebar-border": c.sidebarBorder ?? c.border ?? mix(88), "row-hover": c.sidebarRowHover ?? mix(94), "row-selected": c.sidebarRowSelected ?? mix(89),
    warning: c.warningForeground!, error: c.errorForeground!,
    primary, "primary-text": c.messageActionForeground ?? `oklch(from ${primary} clamp(0, calc((0.6 - l) * 1000), 1) 0 0)`,
  };
  return `:root{color-scheme:${shown};${Object.entries(all).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
}

type Shown = { light: ThemeFile | null; dark: ThemeFile | null; mode: string };

/** What the user picked in the window. T3 Code decides the same way: hooks/useTheme.ts and themePalette.ts. */
function fromWindow(kept: Record<string, string> | null): Shown | null {
  if (!kept?.theme) return null;
  const list = (key: string): ThemeFile[] => {
    try { const v = JSON.parse(kept[key] ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  const themes = [...(builtIn as ThemeFile[]), ...list("themes:v1"), ...list("environment-themes:v1")];
  const find = (id: unknown) => themes.find((t) => t?.id === id) ?? null;
  const theme = find(kept.theme);
  const stock = ["system", "light", "dark"].includes(kept.theme);
  if (!theme && !stock) return null; // a theme this page does not know
  let halves: Record<string, unknown> = {};
  try { halves = JSON.parse(kept["theme-halves:v1"] ?? "null") ?? {}; } catch {}
  const half = (a: Appearance) => {
    const t = find(halves[a]);
    return t && (t.appearance === a || t.variants?.[a]) ? t : theme;
  };
  const mode = kept["theme-appearance-mode"] ?? (kept["theme-follow-system"] === "true" ? "system" : theme?.appearance ?? kept.theme);
  return { light: half("light"), dark: half("dark"), mode };
}

function fromSettings(folder: string): Shown {
  const settings = read(path.join(folder, "settings.json")) ?? {};
  const id = String(settings.defaultTheme ?? "");
  const theme = (builtIn as ThemeFile[]).find((t) => t.id === id)
    ?? (/^[a-z0-9-]+$/.test(id) ? (read(path.join(folder, "themes", `${id}.json`)) as ThemeFile | null) : null);
  return { light: theme, dark: theme, mode: String(settings.defaultAppearance ?? "") };
}

export function themeCss(folder = path.join(process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"), "userdata"), kept = windowTheme()): string {
  const { light, dark, mode } = fromWindow(kept) ?? fromSettings(folder);
  if (mode === "light") return variables(light, "light");
  if (mode === "dark") return variables(dark, "dark");
  return `${variables(light, "light")}@media (prefers-color-scheme:dark){${variables(dark, "dark")}}`;
}
