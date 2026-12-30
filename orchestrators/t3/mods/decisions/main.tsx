// @ts-nocheck
// Decisions full-access places for T3 Code. Native card DOM (view.js) + T3 Code's own HtmlRenderFrame.
// No custom iframe protocol, sandbox, theme or height code: T3's HtmlRenderFrame renders every HTML visual.
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { getLocale, onLocaleChange } from "gt-react";

import { HtmlRenderFrame } from "~/components/chat/HtmlRenderFrame";
import * as ChatMarkdownModule from "~/components/ChatMarkdown";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import { openUrlInPreview } from "~/browser/openFileInPreview";
import { canOpenLinksInApp } from "~/browser/browserLinkTarget";
import { useOpenInSystemBrowser } from "~/browser/useOpenInSystemBrowser";
import { previewEnvironment } from "~/state/preview";
import { useAtomCommand } from "~/state/use-atom-command";
import { useHtmlRenderTheme } from "~/hooks/useHtmlRenderTheme";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { appAtomRegistry } from "~/rpc/atomRegistry";

// T3 Code hands a module over as a namespace; t3-forge's default interop nests one more namespace level.
const ChatMarkdown: any = (ChatMarkdownModule as any).default?.default ?? (ChatMarkdownModule as any).default ?? ChatMarkdownModule;

import { makeView } from "./view.js";
import { setLanguageSource } from "./words.js";
import { mountInbox } from "./inbox.js";
import { mountFocus } from "./focus.js";
import styleCss from "./style.css";
import focusCss from "./focus.css";
import deckCss from "./deck.css";

// --- CSS scoping so the mod's sheets apply inside .decisions-scope and never to T3's own page ---
const splitSelectors = (list: string): string[] => {
  const out: string[] = [];
  let cur = "", depth = 0, quote = "";
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (quote) { cur += ch; if (ch === quote && list[i - 1] !== "\\") quote = ""; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "[") depth++;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

const scopeOne = (selector: string, rootSelector: string): string => {
  let s = selector.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  if (!s) return s;
  const lead = /^(:root|html|body)(?=$|[\s>+~.#:[\],)])/.exec(s);
  if (lead) return rootSelector + s.slice(lead[1].length);
  if (/^\[(data-phone|data-dark)\]/.test(s)) return rootSelector + s;
  s = s.replace(/(^|[\s>+~(,])(:root)(?![\w-])/g, `$1${rootSelector}`);
  if (s.startsWith(rootSelector)) return s;
  return `${rootSelector} ${s}, ${rootSelector}${s}`;
};

export function scopeCss(input: string, rootSelector: string): string {
  const css = input.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import\s+(?:url\([^)]*\)|[^;]+);/g, "");
  const walk = (text: string): string => {
    let out = "", i = 0, quote = "", parens = 0, brackets = 0, prelude = "";
    const matchBlock = (from: number) => {
      let depth = 1, q = "", p = 0, b = 0;
      for (let j = from + 1; j < text.length; j++) {
        const c = text[j];
        if (q) { if (c === q && text[j - 1] !== "\\") q = ""; continue; }
        if (c === '"' || c === "'") { q = c; continue; }
        if (c === "(") p++; else if (c === ")") p = Math.max(0, p - 1);
        if (c === "[") b++; else if (c === "]") b = Math.max(0, b - 1);
        if (p === 0 && b === 0) { if (c === "{") depth++; else if (c === "}" && --depth === 0) return j; }
      }
      return text.length;
    };
    while (i < text.length) {
      const ch = text[i];
      if (quote) { prelude += ch; if (ch === quote && text[i - 1] !== "\\") quote = ""; i++; continue; }
      if (ch === '"' || ch === "'") { quote = ch; prelude += ch; i++; continue; }
      if (ch === "(") parens++; else if (ch === ")") parens = Math.max(0, parens - 1);
      if (ch === "[") brackets++; else if (ch === "]") brackets = Math.max(0, brackets - 1);
      if (ch === "{" && parens === 0 && brackets === 0) {
        const close = matchBlock(i), inner = text.slice(i + 1, close), rawHead = prelude.trim(), head = rawHead.includes(";") ? rawHead.slice(rawHead.lastIndexOf(";") + 1).trim() : rawHead;
        prelude = "";
        if (head.startsWith("@")) {
          const name = head.split(/[\s{]/, 1)[0].toLowerCase();
          const recursive = ["@media", "@supports", "@layer", "@container", "@scope", "@starting-style", "@document"].includes(name);
          out += head + "{" + (recursive ? walk(inner) : inner) + "}";
        } else {
          out += splitSelectors(head).map((s) => scopeOne(s, rootSelector)).filter(Boolean).join(", ") + "{" + inner + "}";
        }
        i = close + 1;
        continue;
      }
      prelude += ch;
      i++;
    }
    return out + prelude;
  };
  return walk(css);
}

const EXTRA_CSS = `
.decisions-scope { background: var(--background); color: var(--foreground); }
.decisions-scope.alone { padding: 0; }
.decisions-scope.decisions-focus { height: 100%; min-height: 0; }
.decisions-scope.dealt { height: 100%; }
`;

let stylesPromise: Promise<void> | null = null;
let injectedStylesTag: HTMLStyleElement | null = null;
function ensureStyles(part: { baseUrl: string }): Promise<void> {
  if (stylesPromise) return stylesPromise;
  stylesPromise = (async () => {
    const [baseCss, iconsCss] = await Promise.all([
      fetch(`${part.baseUrl}/@base.css`).then((r) => (r.ok ? r.text() : "")),
      fetch(`${part.baseUrl}/@icons.css`).then((r) => (r.ok ? r.text() : "")),
    ]);
    const tag = document.createElement("style");
    tag.dataset.decisionsStyles = "1";
    tag.textContent = [
      scopeCss(baseCss, ".decisions-scope"),
      scopeCss(iconsCss, ".decisions-scope"),
      scopeCss(styleCss, ".decisions-scope"),
      scopeCss(deckCss, ".decisions-deckable"),
      scopeCss(focusCss, ".decisions-focus"),
      EXTRA_CSS,
    ].join("\n");
    document.head.append(tag);
    injectedStylesTag = tag;
  })().catch((error) => { stylesPromise = null; throw error; });
  return stylesPromise;
}

// --- Hub connection and server-part calls (same @call wire and NotSent semantics as t3-forge's api/link.js) ---
function hubUrl(raw: string): string {
  return location.hostname === "127.0.0.1" ? raw.replace("//127.0.0.1:", "//localhost:") : raw;
}

async function loadModInfo(modId: string) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const connResponse = await fetch("/t3-forge.json");
      if (!connResponse.ok) throw new Error("No t3-forge connection file");
      const given = await connResponse.json(), hub = hubUrl(given.hub);
      const modsResponse = await fetch(`${hub}/mods`, { headers: { authorization: `Bearer ${given.key}` } });
      if (!modsResponse.ok) throw new Error(await modsResponse.text());
      const mods = await modsResponse.json();
      const found = mods.find((m: any) => m.id === modId && m.base);
      if (found) return { hub, key: given.key, info: found };
    } catch (error) { lastError = error; }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError instanceof Error ? lastError : new Error("Decisions server part not found");
}

function createPart(modId: string) {
  const listeners = new Set<() => void>(), showListeners = new Set<(s: any) => void>(), lookListeners = new Set<(l: string) => void>();
  let conn: any = null, timer: ReturnType<typeof setInterval> | null = null, inFlight: Promise<any> | null = null, disposed = false;
  let snapshot: any = null, raw = "", lastShowJson = "", lastLook: string | null = null;
  let readyResolve!: (value: any) => void, readyReject!: (error: any) => void, tries = 0;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  void ready.catch(() => {}); // handled by mount's catch

  const notSent = () => Object.assign(new Error("Not sent: the mods' hub gave no answer. Try again"), { name: "NotSentError" });

  async function call(name: string, input?: unknown) {
    if (!conn) conn = await loadModInfo(modId);
    const body = input === undefined ? "" : JSON.stringify(input), late = new AbortController();
    let timerId: ReturnType<typeof setTimeout> = setTimeout(() => { timerId = setTimeout(() => late.abort(), 100); }, 6000) as unknown as ReturnType<typeof setTimeout>;
    let response;
    try { response = await fetch(`${conn.hub}${conn.info.base}/@call/${name}?at=${Date.now()}`, { method: "POST", body, signal: late.signal }); }
    catch { throw notSent(); }
    finally { clearTimeout(timerId); }
    if (response.status === 410) throw notSent();
    if (!response.ok) throw new Error(await response.text());
    const { value, error } = await response.json();
    if (error !== undefined) throw new Error(error);
    return value;
  }

  function runFetch(): Promise<any> {
    return (async () => {
      try {
        const result: any = await call("current");
        if (disposed) return snapshot;
        tries = 0;
        const nextRaw = JSON.stringify([result.state, result.look, result.show]);
        if (nextRaw !== raw) {
          const prevLook = lastLook, prevShow = lastShowJson;
          raw = nextRaw;
          snapshot = result;
          if (result.look !== prevLook) { lastLook = result.look; for (const cb of [...lookListeners]) cb(result.look); }
          const showJson = JSON.stringify(result.show);
          if (showJson !== prevShow) { lastShowJson = showJson; for (const cb of [...showListeners]) cb(result.show); }
          for (const cb of [...listeners]) cb(snapshot);
        }
        readyResolve(snapshot);
        return snapshot;
      } catch (error) {
        tries++;
        if (!snapshot && tries > 30) readyReject(error);
        return snapshot;
      } finally { inFlight = null; }
    })();
  }
  function refresh(fresh = false): Promise<any> {
    if (disposed) return Promise.resolve(snapshot);
    if (inFlight && !fresh) return inFlight;
    const next = (inFlight ?? Promise.resolve()).then(() => runFetch(), () => runFetch());
    inFlight = next;
    next.then(() => { if (inFlight === next) inFlight = null; });
    return next;
  }

  const onWindowFocus = () => void refresh();
  void refresh();

  return {
    call,
    refresh,
    async ready() {
      await ready;
      if (!timer && !disposed) {
        timer = setInterval(() => void refresh(), 1500);
        window.addEventListener("focus", onWindowFocus);
      }
      return snapshot;
    },
    state: () => snapshot?.state,
    look: () => snapshot?.look ?? "list",
    show: () => snapshot?.show ?? null,
    subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    onShow(cb: (s: any) => void) { showListeners.add(cb); return () => { showListeners.delete(cb); }; },
    onLook(cb: (l: string) => void) { lookListeners.add(cb); return () => { lookListeners.delete(cb); }; },
    get uses() { return conn?.info?.uses ?? []; },
    async startStyles() {
      conn = conn ?? await loadModInfo(modId);
      await ensureStyles({ baseUrl: `${conn.hub}${conn.info.base}` });
    },
    dispose() { disposed = true; if (timer) clearInterval(timer); timer = null; window.removeEventListener("focus", onWindowFocus); listeners.clear(); showListeners.clear(); lookListeners.clear(); },
  };
}

// Visual slots for React portals of T3's own HtmlRenderFrame into native card DOM.
function createVisualStore() {
  const slots = new Map<HTMLElement, any>(), keys = new Map<HTMLElement, string>();
  const listeners = new Set<() => void>();
  let version = 0, queued = false, observer: MutationObserver | null = null;
  const notify = () => { version++; for (const l of [...listeners]) l(); };
  const schedule = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      let removed = false;
      for (const el of [...slots.keys()]) if (!el.isConnected) { slots.delete(el); removed = true; }
      notify();
    });
  };
  return {
    add(el: HTMLElement, visual: any) { slots.set(el, visual); schedule(); },
    version: () => version,
    entries: () => [...slots.entries()].filter(([el]) => el.isConnected).map(([el, visual]) => {
      if (!keys.has(el)) keys.set(el, `v-${Math.random().toString(36).slice(2, 10)}`);
      return [el, visual, keys.get(el)] as const;
    }),
    subscribe(cb: () => void) {
      listeners.add(cb);
      if (!observer && typeof MutationObserver !== "undefined") {
        observer = new MutationObserver(() => schedule());
        if (document.body) observer.observe(document.body, { childList: true, subtree: true });
      }
      return () => { listeners.delete(cb); if (!listeners.size && observer) { observer.disconnect(); observer = null; } };
    },
    dispose() { observer?.disconnect(); observer = null; slots.clear(); listeners.clear(); },
  };
}

/** Plain text shown for the instant before T3's Markdown portal takes the slot. */
function plainMarkdown(text: string): string {
  return String(text ?? "")
    .replace(/^```[^\n]*\n?/gm, "").replace(/```/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm, "")
    .trim();
}

// Slots whose text is rendered by T3 Code's own ChatMarkdown component.
function createMarkdownStore() {
  const slots = new Map<HTMLElement, { text: string; inline: boolean }>(), keys = new Map<HTMLElement, string>();
  const listeners = new Set<() => void>();
  let version = 0, queued = false;
  const notify = () => { version++; for (const listener of [...listeners]) listener(); };
  const schedule = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; notify(); });
  };
  return {
    add(el: HTMLElement, text: string, { inline = false }: { inline?: boolean } = {}) {
      const raw = typeof text === "string" ? text : "";
      if (!raw) { slots.delete(el); el.replaceChildren(); schedule(); return; }
      slots.set(el, { text: raw, inline });
      const fallback = document.createElement("span");
      fallback.className = "md-fallback";
      fallback.textContent = plainMarkdown(raw);
      el.replaceChildren(fallback);
      schedule();
    },
    version: () => version,
    entries: () => [...slots.entries()].map(([el, item]) => {
      if (!keys.has(el)) keys.set(el, `md-${Math.random().toString(36).slice(2, 10)}`);
      return [el, item, keys.get(el)] as const;
    }),
    subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    dispose() { slots.clear(); keys.clear(); listeners.clear(); },
  };
}

function MarkdownPortal({ el, text, inline, environmentId }: { el: HTMLElement; text: string; inline: boolean; environmentId: any }) {
  useLayoutEffect(() => {
    for (const fallback of el.querySelectorAll(":scope > .md-fallback")) fallback.remove();
  }, [el, text]);
  return (
    <ChatMarkdown
      text={text}
      cwd={undefined}
      environmentId={environmentId}
      lineBreaks
      parseRawHtml={false}
      inline={inline}
      className={inline ? "decisions-md decisions-md-inline" : "decisions-md"}
    />
  );
}

function MarkdownPortals({ store, environmentId }: { store: any; environmentId: any }) {
  useSyncExternalStore(store.subscribe, store.version, store.version);
  return (
    <>
      {store.entries().map(([el, item, key]: any) =>
        createPortal(<MarkdownPortal el={el} text={item.text} inline={item.inline} environmentId={environmentId} />, el, key),
      )}
    </>
  );
}

function VisualsPortals({ store, environmentId }: { store: any; environmentId: any }) {
  useSyncExternalStore(store.subscribe, store.version, store.version);
  if (!environmentId) return null;
  return (
    <>
      {store.entries().map(([el, visual, key]) =>
        createPortal(
          <HtmlRenderFrame environmentId={environmentId} htmlRender={{ attachmentId: visual.attachmentId, title: visual.title, height: visual.height }} threadRef={undefined} />,
          el,
          key,
        ),
      )}
    </>
  );
}

function ownModId(): string {
  const text = (document.currentScript as HTMLScriptElement | null)?.textContent ?? "";
  const match = /window\.t3ForgeStart\("([^"]+)"/.exec(text);
  return match?.[1] ?? "decisions";
}

function createRuntime(place: string, modId: string, forge: any, mountFn: any, live: { current: any }) {
  const seq = ++createRuntime.counter, idPrefix = `dp${seq}-`;
  const store = createVisualStore();
  const markdown = createMarkdownStore();
  const part = createPart(modId);
  const contextListeners = new Set<() => void>(), openListeners = new Set<(v: any) => void>(), inputListeners = new Set<() => void>(), localCleanups = new Set<() => void>();
  let opened: any = live.current.props.opened ?? null, disposed = false, started = false;

  const io = {
    async call(name: string, body?: any) {
      const value = await part.call(name, body);
      if (!disposed && !["current", "thread", "image"].includes(name)) await part.refresh(true);
      return value;
    },
    async openLink(url: string) {
      if (!part.uses.includes("open-link")) throw new Error("This mod does not have permission to open links.");
      return live.current.openUrl(url);
    },
    pictures(list: any[], index: number) { if (!disposed) live.current.setPictures({ images: list, index }); },
    writingBox: { focus() {}, send() {} },
    threads: {
      async open(ref: { environmentId: string; threadId: string }) {
        if (!ref?.environmentId || !ref?.threadId) return;
        await live.current.navigate({ to: "/$environmentId/$threadId", params: { environmentId: ref.environmentId, threadId: ref.threadId } });
        closePlace();
      },
    },
  };

  const closePlace = () => {
    if (place !== "modal") return forge.close();
    const popup = (live.current.rootEl as HTMLElement | null)?.closest('[data-slot="dialog-popup"]');
    const button = popup?.querySelector(':scope > button[aria-label="Close"]') as HTMLButtonElement | null;
    if (button) button.click(); else forge.close();
  };

  const bridge: any = {
    idPrefix,
    persistPrefix: `${modId}:${place}`,
    io,
    callServer: (name: string, input: unknown) => part.call(name, input),
    makeView: (name: string) => makeView({ io, visualsStore: store, markdown: (el: HTMLElement, text: string, opts?: any) => markdown.add(el, text, opts), idPrefix: `${idPrefix}${name}-`, persistKey: `${modId}:${name}`, languageOf: () => live.current.language }),
    onState(cb: (s: any) => void) {
      let last: any = null;
      const run = () => { const next = part.state(); if (next && next !== last) { last = next; cb(next); } };
      run();
      return part.subscribe(run);
    },
    onShow: (cb: (s: any) => void) => part.onShow(cb),
    onLook: (cb: (l: string) => void) => part.onLook(cb),
    onContext(cb: () => void) { contextListeners.add(cb); return () => { contextListeners.delete(cb); }; },
    onOpen(cb: (o: any) => void) {
      openListeners.add(cb);
      if (place === "panel" || place === "page") {
        const consume = (ev: any) => {
          if (ev.place !== place || ev.at <= (lineBus.consumed.get(place) ?? 0)) return;
          lineBus.consumed.set(place, ev.at);
          if (!disposed) { opened = { thread: ev.thread, action: false, count: ev.at }; cb(opened); }
        };
        const listener = (ev: any) => consume(ev);
        lineBus.listeners.add(listener);
        const existing = lineBus.opens.get(place);
        if (existing) consume(existing);
        const cleanup = () => lineBus.listeners.delete(listener);
        localCleanups.add(cleanup);
        if (opened) queueMicrotask(() => { if (!disposed) cb(opened); });
        return () => { openListeners.delete(cb); localCleanups.delete(cleanup); cleanup(); };
      }
      if (opened) queueMicrotask(() => { if (!disposed) cb(opened); });
      return () => { openListeners.delete(cb); };
    },
    onInput(cb: () => void) { inputListeners.add(cb); return () => { inputListeners.delete(cb); }; },
    input: () => live.current.props.input,
    opened: () => opened,
    show: () => part.show(),
    look: () => part.look(),
    open: (where: string) => forge.open(where),
    close: closePlace,
  };

  return {
    store,
    markdown,
    updateProps(props: any) {
      const nextOpened = props.opened ?? null;
      if (nextOpened && nextOpened !== opened) {
        opened = nextOpened;
        queueMicrotask(() => { if (!disposed) for (const cb of [...openListeners]) cb(opened); });
      }
      if (props.input !== undefined) queueMicrotask(() => { if (!disposed) for (const cb of [...inputListeners]) cb(); });
    },
    notifyContext() { if (started) for (const cb of [...contextListeners]) cb(); },
    async mount(rootEl: HTMLElement) {
      live.current.rootEl = rootEl;
      await part.startStyles();
      await part.ready();
      if (disposed) return;
      started = true;
      return await mountFn(rootEl, bridge, { get input() { return live.current.props.input; }, get opened() { return opened; } });
    },
    dispose() { disposed = true; for (const remove of localCleanups) remove(); part.dispose(); store.dispose(); markdown.dispose(); contextListeners.clear(); openListeners.clear(); inputListeners.clear(); },
  };
}
createRuntime.counter = 0;

const KIT_PALETTE: Record<string, string> = {
  "--background": "--background", "--foreground": "--contrast-foreground", "--muted": "--muted", "--muted-foreground": "--contrast-muted-foreground",
  "--card": "--card", "--card-foreground": "--contrast-card-foreground", "--popover": "--popover", "--popover-foreground": "--contrast-popover-foreground",
  "--secondary": "--secondary", "--secondary-foreground": "--contrast-secondary-foreground", "--border": "--contrast-border", "--input": "--contrast-input", "--ring": "--contrast-ring",
  "--primary": "--primary", "--primary-foreground": "--primary-foreground", "--accent-surface": "--contrast-accent", "--accent-surface-foreground": "--contrast-accent-foreground",
  "--destructive": "--destructive", "--destructive-foreground": "--destructive-foreground", "--destructive-surface": "--error-surface",
  "--warning": "--warning", "--warning-foreground": "--warning-foreground", "--warning-surface": "--warning-surface", "--success": "--success", "--success-foreground": "--success-foreground", "--info": "--info", "--info-foreground": "--info-foreground",
  "--code-background": "--code-background", "--code-foreground": "--code-foreground", "--placeholder": "--contrast-placeholder", "--secondary-label": "--contrast-secondary-label",
  "--icon-muted": "--contrast-icon-muted", "--message-surface": "--message-surface",
  "--scrollbar-thumb": "--app-scrollbar-thumb", "--scrollbar-thumb-hover": "--app-scrollbar-thumb-hover", "--radius": "--radius", "--font-sans": "--font-sans", "--font-mono": "--font-mono",
};

function useKitVariables() {
  const theme = useHtmlRenderTheme();
  const variables = {} as Record<string, string>;
  const root = getComputedStyle(document.documentElement);
  for (const [name, theirs] of Object.entries(KIT_PALETTE)) { const value = root.getPropertyValue(theirs).trim(); if (value) variables[name] = value; }
  return { appearance: theme.appearance, variables: { ...theme.variables, ...variables, "--font-size": root.fontSize, "--font-smoothing": root.getPropertyValue("-webkit-font-smoothing") || "auto" } };
}

function useIsDark() {
  const subscribe = (cb: () => void) => {
    const obs = new MutationObserver(cb);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "data-theme-id", "data-theme-appearance", "data-mode"] });
    return () => obs.disconnect();
  };
  const get = () => getComputedStyle(document.documentElement).colorScheme.includes("dark") || document.documentElement.dataset.mode === "dark";
  return useSyncExternalStore(subscribe, get, get);
}

function useIsPhone() {
  const query = "(max-width: 767px), (pointer: coarse) and (max-height: 500px)";
  const subscribe = (cb: () => void) => { const mq = window.matchMedia(query); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); };
  const get = () => window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, get, get);
}

function closeRuntimeModal() {
  const popup = document.querySelector('[data-mod-modal] [data-slot="dialog-popup"]') ?? document.querySelector('[data-mod-modal]');
  const btn = popup?.querySelector(':scope > button[aria-label="Close"]') as HTMLButtonElement | null;
  if (btn) btn.click();
}
function makePlace(forge: any, modId: string, place: string, mountFn?: (root: HTMLElement, bridge: any, props: any) => any) {
  return function DecisionsPlace(props: any) {
    const rootRef = useRef<HTMLElement | null>(null);
    const live = useRef<any>(null);
    if (!live.current) live.current = {};
    live.current.props = props;
    const [pictures, setPictures] = useState<{ images: any[]; index: number } | null>(null);
    live.current.setPictures = setPictures;
    const language = useSyncExternalStore(onLocaleChange, getLocale);
    live.current.language = language;
    const environmentId = useSyncExternalStore(
      (notify) => appAtomRegistry.subscribe(localEnvironmentIdAtom, notify),
      () => appAtomRegistry.get(localEnvironmentIdAtom) ?? null,
      () => null,
    );
    const navigate = useNavigate();
    live.current.navigate = navigate;
    live.current.envId = environmentId;
    const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
    const openOutside = useOpenInSystemBrowser(environmentId ?? null);
    live.current.openUrl = async (url: string) => {
      if (typeof url !== "string" || !/^https?:\/\//i.test(url) || url.length > 4000) throw new Error("Only http(s) addresses can be opened");
      const m = /^\/([^/]+)\/([^/]+)/.exec(location.pathname), beside = m ? { environmentId: decodeURIComponent(m[1]), threadId: decodeURIComponent(m[2]) } : null;
      if (beside && environmentId && canOpenLinksInApp(beside)) {
        const result = await openUrlInPreview({ threadRef: beside, url, openPreview });
        if (result?._tag !== "Failure") {
          if (place === "modal") closeRuntimeModal();
          return;
        }
      }
      await openOutside(url);
    };
    const kit = useKitVariables(), dark = kit.appearance === "dark", phone = useIsPhone();

    const [runtime, setRuntime] = useState<any>(null);
    useEffect(() => {
      const root = rootRef.current;
      const actualModId = root?.closest("[data-mod-drawn]")?.getAttribute("data-mod-drawn") || modId;
      const rt = createRuntime(place, actualModId, forge, mountFn, live);
      let cancelled = false, stop: (() => void) | void;
      setRuntime(rt);
      if (root) rt.mount(root).then((cleanup) => { if (cancelled) cleanup?.(); else stop = cleanup; }).catch((error) => { console.error(`Decisions ${place}:`, error); });
      return () => { cancelled = true; stop?.(); rt.dispose(); };
    }, [place]);

    useEffect(() => { runtime?.updateProps(props); }, [runtime, props.input, props.opened]);
    useEffect(() => { runtime?.notifyContext(); }, [runtime, language]);

    return (
      <>
        <div
          ref={rootRef}
          className={`decisions-scope ${place === "modal" ? "decisions-focus panes" : place !== "card" ? "decisions-deckable" : ""} ${place === "card" ? "alone" : ""}`}
          data-decisions-place={place}
          data-decisions-mod={rootRef.current?.closest("[data-mod-drawn]")?.getAttribute("data-mod-drawn") || modId}
          data-dark={dark ? "" : undefined}
          data-phone={phone ? "" : undefined}
          lang={language}
          style={{ ...kit.variables, colorScheme: dark ? "dark" : "light", ...(place === "card" ? { padding: 0 } : place === "modal" ? { height: "100%", minHeight: 0 } : {}) }}
          tabIndex={place === "modal" ? -1 : undefined}
        />
        {pictures ? (
          <ExpandedImageDialog
            preview={{ images: pictures.images.map((i) => ({ src: i.src, name: i.name })), index: pictures.index }}
            onClose={() => setPictures(null)}
          />
        ) : null}
        {runtime ? <VisualsPortals store={runtime.store} environmentId={environmentId} /> : null}
        {runtime ? <MarkdownPortals store={runtime.markdown} environmentId={environmentId} /> : null}
      </>
    );
  };
}

function mountCard(root: HTMLElement, bridge: any, props: { input?: { id?: string } | null }) {
  root.classList.add("alone");
  const view = bridge.makeView("card");
  const { cardOf, el, finishedOnes, onChange, put, reopened, say, stageText } = view;
  let state: any = null;
  function draw() {
    root.lang = say().locale;
    const id = props.input?.id;
    if (!state || !id) return;
    const d = state.decisions.find((one: any) => one.id === id) ?? finishedOnes().find((one: any) => one.id === id), stage = state.answered[id];
    if (d) return put(root, [cardOf(d, state)]);
    root.replaceChildren(el("p", "gone", stage ? say().answered(stageText(stage)) : state.lost ? say().lost : say().gone));
  }
  onChange(draw);
  const offContext = bridge.onContext(draw);
  const offInput = bridge.onInput?.(draw);
  const offState = bridge.onState((next: any) => { state = next; reopened(next.decisions, next.answered, next.postponed, next.lost); draw(); });
  return () => { offState(); offContext(); offInput?.(); };
}

const lineBus = {
  opens: new Map<string, { at: number; thread: any }>(),
  consumed: new Map<string, number>(),
  listeners: new Set<(ev: { place: string; at: number; thread: any }) => void>(),
  onMessage(event: MessageEvent) {
    const d = event.data as any;
    if (!d || typeof d !== "object" || (d.__decisionsOpen !== "panel" && d.__decisionsOpen !== "page") || !d.thread) return;
    const rec = { place: d.__decisionsOpen as string, at: Date.now(), thread: d.thread };
    lineBus.opens.set(rec.place, rec);
    for (const listener of [...lineBus.listeners]) listener(rec);
  },
};

export default function start(forge: any) {
  const modId = ownModId();
  window.addEventListener("message", lineBus.onMessage);
  forge.place("card", makePlace(forge, modId, "card", mountCard));
  forge.place("panel", makePlace(forge, modId, "panel", (root: HTMLElement, bridge: any) => mountInbox(root, bridge)));
  forge.place("page", makePlace(forge, modId, "page", (root: HTMLElement, bridge: any) => mountInbox(root, bridge)));
  forge.place("modal", makePlace(forge, modId, "modal", (root: HTMLElement, bridge: any) => mountFocus(root, bridge)));

  return () => {
    window.removeEventListener("message", lineBus.onMessage);
    lineBus.listeners.clear();
    lineBus.opens.clear();
    lineBus.consumed.clear();
    injectedStylesTag?.remove();
    injectedStylesTag = null;
    stylesPromise = null;
  };
}
