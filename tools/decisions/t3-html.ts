// Prepares a self-contained HTML visual for T3 Code's own HtmlRenderFrame: T3's own bootstrap is injected
// (so its asset route serves T3's theme, height and link bridges) and the result is written as
// <attachmentId>.html into T3's attachments folder. Only the reference is stored on the decision record.
//
// htmlRenderTheme, hasViewportMeta, blankNonMarkup, injectHtmlRenderBootstrap and the viewport-height check
// below are adapted from T3 Code (MIT, see NOTICE.md). Do not fork a different runtime renderer: rendering,
// sandboxing, theme sync and height measurement all belong to T3's HtmlRenderFrame.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { base as BASE_CSS, bootstrap as BOOTSTRAP } from "./html-render-assets.ts";
import { T3_CODE_DARK_THEME_COLORS, T3_CODE_LIGHT_THEME_COLORS } from "./html-render-palettes.ts";
import { type HtmlVisual, Refused, t3AttachmentsDir } from "./store.ts";

const DEFAULT_FONTS = {
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  mono: '"SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

const FIXED_COLORS = {
  light: { success: "#10b981", successForeground: "#047857", info: "#2563eb", infoForeground: "#1d4ed8", chart: ["#0d9488", "#d97706", "#9333ea", "#e11d48", "#65a30d"] },
  dark: { success: "#10b981", successForeground: "#34d399", info: "#3b82f6", infoForeground: "#60a5fa", chart: ["#2dd4bf", "#fbbf24", "#c084fc", "#fb7185", "#a3e635"] },
} as const;

type Rgb = readonly [number, number, number];
type Palette = Record<string, string>;

function parseHexColor(color: string): Rgb | undefined {
  if (!/^#[0-9a-f]{6}$/iu.test(color)) return undefined;
  const channel = (offset: number) => Number.parseInt(color.slice(offset, offset + 2), 16);
  return [channel(1), channel(3), channel(5)];
}
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((value) => { const scaled = value / 255; return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrastRatio(a: Rgb, b: Rgb): number {
  const [first, second] = [luminance(a), luminance(b)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
function graphicColorOn(color: string, background: string): string {
  const ink = parseHexColor(color), paper = parseHexColor(background);
  if (ink === undefined || paper === undefined || contrastRatio(ink, paper) >= 3) return color;
  const target = contrastRatio([255, 255, 255], paper) >= contrastRatio([0, 0, 0], paper) ? 255 : 0;
  let mixed = ink;
  for (let step = 1; step <= 20 && contrastRatio(mixed, paper) < 3; step += 1) {
    const toward = (value: number) => Math.round(value + ((target - value) * step) / 20);
    mixed = [toward(ink[0]), toward(ink[1]), toward(ink[2])];
  }
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/** T3's `htmlRenderTheme` on T3's stock t3-code palettes. */
export function htmlRenderTheme(colors: Palette, appearance: "light" | "dark") {
  const fixed = FIXED_COLORS[appearance], accent = graphicColorOn(colors.accent!, colors.canvas!);
  return {
    appearance,
    variables: {
      "--background": colors.canvas, "--foreground": colors.text, "--muted": colors.muted, "--muted-foreground": colors.mutedForeground,
      "--card": colors.surface, "--card-foreground": colors.text, "--popover": colors.surfaceOverlay, "--popover-foreground": colors.text,
      "--secondary": colors.secondary, "--secondary-foreground": colors.secondaryForeground, "--border": colors.border, "--input": colors.input,
      "--ring": colors.focus, "--primary": colors.messageAction, "--primary-foreground": colors.messageActionForeground,
      "--accent": accent, "--accent-foreground": colors.accentForeground, "--accent-surface": colors.accentSurface, "--accent-surface-foreground": colors.accentSurfaceForeground,
      "--destructive": colors.error, "--destructive-foreground": colors.errorForeground, "--destructive-surface": colors.errorSurface,
      "--warning": colors.warning, "--warning-foreground": colors.warningForeground, "--warning-surface": colors.warningSurface,
      "--success": fixed.success, "--success-foreground": fixed.successForeground, "--info": fixed.info, "--info-foreground": fixed.infoForeground,
      "--code-background": colors.codeBackground, "--code-foreground": colors.codeForeground, "--chart-1": accent,
      ...Object.fromEntries(fixed.chart.map((color, index) => [`--chart-${index + 2}`, color])),
      "--radius": "0.625rem", "--font-sans": DEFAULT_FONTS.sans, "--font-mono": DEFAULT_FONTS.mono,
    } as Record<string, string>,
  };
}

const rootRule = (theme: { appearance: string; variables: Record<string, string> }) =>
  `:root{color-scheme:${theme.appearance};${Object.entries(theme.variables).map(([name, value]) => `${name}:${value};`).join("")}}`;

function hasViewportMeta(markup: string): boolean {
  for (const [, attrs = ""] of markup.matchAll(/<meta(?=[\s/])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi)) {
    for (const [, attrName, doubleQuoted, singleQuoted, unquoted] of attrs.matchAll(/([^\s"'/<=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      if (attrName?.toLowerCase() === "name") {
        const value = doubleQuoted ?? singleQuoted ?? unquoted;
        if (value?.toLowerCase() === "viewport") return true;
        break;
      }
    }
  }
  return false;
}
function bootstrapMarkup(markup: string): string {
  const light = htmlRenderTheme(T3_CODE_LIGHT_THEME_COLORS as unknown as Palette, "light");
  // Default theme sheet: stock dark root + stock light under prefers-color-scheme (also covers the scriptless static view).
  const darkStock = htmlRenderTheme(T3_CODE_DARK_THEME_COLORS as unknown as Palette, "dark");
  const defaultCss = `${rootRule(darkStock)}@media (prefers-color-scheme: light){${rootRule(light)}}`;
  return [
    /<meta\s[^<>]*charset/i.test(markup.slice(0, 4096)) ? "" : '<meta charset="utf-8">',
    hasViewportMeta(markup) ? "" : '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style id="t3-theme">${defaultCss}</style>`,
    `<style>${BASE_CSS}</style>`,
    `<script>${BOOTSTRAP}</script>`,
  ].join("");
}
const blankNonMarkup = (html: string) => {
  const scan = html.replace(
    /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(script|style|textarea|title|xmp|iframe|noembed|noframes|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)|<plaintext\b[\s\S]*$/gi,
    (match) => " ".repeat(match.length),
  );
  const parts: string[] = [];
  let depth = 0, start = 0, at = 0;
  for (const match of scan.matchAll(/<(\/?)template(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?\/?>/gi)) {
    if (!match[1]) { if (depth++ === 0) start = match.index; }
    else if (depth > 0 && --depth === 0) {
      const end = match.index + match[0].length;
      parts.push(scan.slice(at, start), " ".repeat(end - start));
      at = end;
    }
  }
  if (depth > 0) { parts.push(scan.slice(at, start), " ".repeat(scan.length - start)); at = scan.length; }
  parts.push(scan.slice(at));
  return parts.join("");
};

/** Verbatim logic of T3's `injectHtmlRenderBootstrap` with T3's `base` and `bootstrap` assets. */
export function injectHtmlRenderBootstrap(html: string): string {
  const scan = blankNonMarkup(html), markup = bootstrapMarkup(scan);
  const headOpen = /<head(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (headOpen) { const at = headOpen.index + headOpen[0].length; return html.slice(0, at) + markup + html.slice(at); }
  const htmlOpen = /<html(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (htmlOpen) { const at = htmlOpen.index + htmlOpen[0].length; return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`; }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) { const at = doctype[0].length; return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`; }
  return `<!doctype html><head>${markup}</head>${html}`;
}

// --- T3's viewport-height guard (returns the offending unit instead of Effect.fail) ---
const TAG_BODY = String.raw`(?:=[\t\n\f\r ]*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)|[^>])*`;
const HTML_CSS_SOURCE = new RegExp(
  String.raw`<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<script(?=[\s/>])(${TAG_BODY})(?:>|$)([\s\S]*?)(?:<\/script\s*>|$)|<style(?=[\s/>])${TAG_BODY}(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|<[a-z](${TAG_BODY})`,
  "gi",
);
const TAG_STYLE = /\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))|=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s>]*)/gi;
const SCRIPT_STYLE = /<!--[\s\S]*?(?:-->|$)|<style(?=[\s/>])[^>]*(?:>|$)([\s\S]*?)(?:<\/style\s*>|$)|\sstyle\s*=\s*(?:"([^"]*)(?:"|$)|'([^']*)(?:'|$)|([^\s>]+))/gi;
const VIEWPORT_HEIGHT_LENGTH = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?[sld]?v(?:h|b|max)(?![\w-])`;
const VIEWPORT_HEIGHT_UNIT = new RegExp(String.raw`(?<![\w.+/\\-])${VIEWPORT_HEIGHT_LENGTH}`, "i");
const CSS_VIEWPORT_HEIGHT_UNIT = new RegExp(
  String.raw`\\[\s\S][\w-]*|url\((?!\s*["'])[^)]*\)?|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n\f])*"?|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n\f])*'?|((?<![\w.+\\-])${VIEWPORT_HEIGHT_LENGTH})`,
  "gi",
);
const SIMPLE_ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };
function decodeHtmlAttribute(value: string): string {
  return value.replace(/&(?:([a-z][a-z\d]*)(;?)|#(?:(\d+)|x([a-f\d]+));?)/gi, (reference, name, term, decimal, hex) => {
    if (name !== undefined) return term === ";" || SIMPLE_ENTITIES[name] ? SIMPLE_ENTITIES[name] ?? reference : reference;
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\uFFFD";
    return String.fromCodePoint(code);
  });
}
const findInCss = (css: string) => { for (const [, found] of css.matchAll(CSS_VIEWPORT_HEIGHT_UNIT)) if (found !== undefined) return found; return undefined; };
const findInStyleAttributes = (tag: string) => {
  for (const [, ...values] of tag.matchAll(TAG_STYLE)) {
    for (const css of values) { const found = css === undefined ? undefined : findInCss(decodeHtmlAttribute(css)); if (found !== undefined) return found; }
  }
  return undefined;
};
const findInScript = (script: string) => {
  for (const [, ...captures] of script.matchAll(SCRIPT_STYLE)) {
    for (const css of captures) { const found = css === undefined ? undefined : VIEWPORT_HEIGHT_UNIT.exec(css)?.[0]; if (found !== undefined) return found; }
  }
  return undefined;
};
/** Returns the offending viewport height unit (`100vh` etc.), or undefined. T3 refuses these for grow-to-fit frames. */
export function viewportHeightUnit(html: string): string | undefined {
  for (const [, scriptTag, script, sheet, tag] of html.matchAll(HTML_CSS_SOURCE)) {
    const found = script !== undefined ? (findInStyleAttributes(scriptTag ?? "") ?? findInScript(script)) : tag !== undefined ? findInStyleAttributes(tag) : findInCss(sheet ?? "");
    if (found !== undefined) return found;
  }
  return undefined;
}

export const HTML_VISUAL_MAX_BYTES = 2 * 1024 * 1024;
export const HTML_VISUAL_HEIGHT = { min: 80, max: 2000, default: 360 };

export function validHtmlHeight(height: number): boolean {
  return Number.isInteger(height) && height >= HTML_VISUAL_HEIGHT.min && height <= HTML_VISUAL_HEIGHT.max;
}

const HTML_DOCUMENT_START = /^\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<div[\s>]|<section[\s>]|<main[\s>]|<article[\s>]|<svg[\s>]|<figure[\s>]|<table[\s>]|<p[\s>]|<h[1-6][\s>])/i;

const decodeText = (s: string) => s
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&")
  .replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

function cleanLabel(raw: string, fallback: string, max = 200): string {
  const s = decodeText(raw).slice(0, max).trim();
  return s || fallback;
}

/**
 * Validates and publishes one HTML file into `dir` (defaults to `t3AttachmentsDir()`).
 * `attachmentId` is optional so tests/tools can derive a deterministic id, otherwise `decision-<uuid>-html`.
 * Returns the `HtmlVisual` reference and the written path; caller cleans up on later failure if needed.
 */
export function publishHtmlToDir(dir: string, sourcePath: string, opts: { height?: number; title?: string; caption?: string; attachmentId?: string } = {}): { visual: HtmlVisual; file: string } {
  const height = opts.height ?? HTML_VISUAL_HEIGHT.default;
  if (!validHtmlHeight(height)) throw new Refused(`--html-height must be an integer from ${HTML_VISUAL_HEIGHT.min} to ${HTML_VISUAL_HEIGHT.max}`);
  let real: string;
  try { real = fs.realpathSync(path.resolve(sourcePath)); } catch { throw new Refused(`HTML file not found: ${sourcePath}`); }
  if (!/\.html?$/i.test(real)) throw new Refused(`HTML visual must be an .html file, not ${path.basename(real)}`);
  const st = fs.statSync(real, { throwIfNoEntry: false });
  if (!st?.isFile()) throw new Refused(`HTML visual is not a regular file: ${sourcePath}`);
  if (st.nlink !== 1) throw new Refused(`HTML visual must not be a hard link: ${sourcePath}`);
  if (st.size === 0 || st.size > HTML_VISUAL_MAX_BYTES) throw new Refused(`HTML visual must be non-empty and at most ${HTML_VISUAL_MAX_BYTES / (1024 * 1024)} MB`);
  const html = fs.readFileSync(real, "utf8");
  if (!HTML_DOCUMENT_START.test(html)) throw new Refused(`HTML visual does not start with an HTML document or element: ${path.basename(real)}`);
  const unit = viewportHeightUnit(html);
  if (unit) throw new Refused(`The page uses a viewport height unit (${unit}). The frame grows to fit the page; let content set the height or use fixed px heights.`);
  if (/(?:\bsrc|\bhref)\s*=\s*["']?\s*(?:file:\/\/|\/Users\/|\/home\/)/i.test(html)) throw new Refused("Local file paths in HTML do not load in T3's sandbox; embed images as data: URIs or inline SVG.");

  const fallbackTitle = decodeText(path.basename(real).replace(/\.html?$/i, "")) || "Visual";
  const titleTag = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const title = cleanLabel(opts.title ?? titleTag ?? "", fallbackTitle, 200);
  const caption = cleanLabel(opts.caption ?? title, title, 200);
  const attachmentId = opts.attachmentId ?? `decision-${crypto.randomUUID()}-html`;
  if (!new RegExp(`^decision-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-html$`).test(attachmentId)) throw new Refused("Invalid decision attachment id");

  const prepared = injectHtmlRenderBootstrap(html);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${attachmentId}.html`), temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, prepared, { mode: 0o600 });
  fs.renameSync(temp, file);
  return { visual: { attachmentId, title, height, caption }, file };
}

export function publishHtml(sourcePath: string, opts: { height?: number; title?: string; caption?: string } = {}) {
  return publishHtmlToDir(t3AttachmentsDir(), sourcePath, opts);
}
