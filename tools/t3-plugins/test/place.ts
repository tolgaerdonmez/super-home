// Locators for Decisions' full-access places in T3 Code's main document, alongside FrameLocator helpers for iframe places.
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { walk } from "../.forge/cli/design-walk.ts";

export type AnyFrame = FrameLocator | Locator;

export function drawnFrame(t3OrPage: { page: Page } | Page, place: "card" | "panel" | "page" | "modal", modId = "decisions"): Locator {
  const page: Page = "locator" in (t3OrPage as any) && "context" in (t3OrPage as any) ? (t3OrPage as Page) : (t3OrPage as { page: Page }).page;
  const loc = page.locator(`[data-decisions-place="${place}"][data-decisions-mod="${modId}"]`).first();
  (loc as any).drawnRoot = true;
  return loc;
}

export function frameOf(t3: { page: Page; frame: (place: any, id: string) => FrameLocator }, place: string, id = "decisions"): AnyFrame {
  if ((place === "card" || place === "panel" || place === "page" || place === "modal") && (id === "decisions" || id === "inbox")) {
    return drawnFrame(t3.page, place, id);
  }
  return t3.frame(place, id);
}

export const rootHtml = (frame: AnyFrame): Locator => ((frame as any).drawnRoot ? (frame as Locator) : (frame as FrameLocator).locator("html"));
export const bodyRoot = (frame: AnyFrame): Locator => ((frame as any).drawnRoot ? (frame as Locator) : (frame as FrameLocator).locator("body"));

export async function themeVariables(frame: AnyFrame): Promise<Record<string, string>> {
  return rootHtml(frame).evaluate((el) => Object.fromEntries([...(el as HTMLElement).style].filter((name) => name.startsWith("--")).map((name) => [name, (el as HTMLElement).style.getPropertyValue(name)])));
}

/** `walk` on a drawn place: scope html/element queries to the root and hide T3 chrome outside the root's ancestor chain. */
export async function walkScoped(page: Page, frame: AnyFrame, allowed: any): Promise<string[]> {
  if (!(frame as any).drawnRoot) return walk(page, frame as FrameLocator, allowed);
  const root = (frame as Locator).first();
  const shim = { locator: (selector: string) => (selector === "html" ? root : root.locator(selector)) } as unknown as FrameLocator;
  await root.evaluate((el) => el.setAttribute("data-walk-root", "1"));
  await page.evaluate(() => {
    const root = document.querySelector("[data-walk-root]") as HTMLElement;
    const saved = new Map<HTMLElement, { style: string; tabindex: string | null }>();
    const remember = (el: HTMLElement) => { if (!saved.has(el)) saved.set(el, { style: el.getAttribute("style") ?? "", tabindex: el.getAttribute("tabindex") }); };
    const chain = new Set<HTMLElement>();
    for (let n: HTMLElement | null = root; n; n = n.parentElement) chain.add(n);
    // Hide sibling subtrees along the chain so chat/sidebar/other tabs never appear in document.body scans.
    for (const member of [...chain]) {
      for (const child of [...member.children]) {
        const el = child as HTMLElement;
        if (chain.has(el) || el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
        remember(el); el.style.display = "none";
      }
    }
    // Ancestors themselves are skipped by design-walk's box ring/scroll checks (no tabindex, no own scroll container).
    for (const member of chain) {
      if (member === root) continue;
      remember(member);
      member.removeAttribute("tabindex");
      member.style.overflow = "visible";
    }
    remember(root);
    root.style.fontSize = "16px";
    (window as any).__walkUndo = () => {
      for (const [el, s] of saved) {
        if (s.style) el.setAttribute("style", s.style); else el.removeAttribute("style");
        if (s.tabindex === null) el.removeAttribute("tabindex"); else el.setAttribute("tabindex", s.tabindex);
      }
      root.removeAttribute("data-walk-root");
    };
  });
  try {
    return await walk(page, shim, allowed);
  } finally {
    await page.evaluate(() => (window as any).__walkUndo?.());
  }
}
