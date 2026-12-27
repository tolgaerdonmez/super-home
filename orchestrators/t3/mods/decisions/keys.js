// The keys that answer a card, in the window and above the writing box. A click works everywhere, so the tab needs none.
import { enlarge, pictureAt } from "./view.js";

const isOpen = (card) => card && !card.matches(".done, .strange, .end");
/** What the keys do on this card, for the line that names them: [[keys, what], …], `what` being a name in the page's words. */
export function keysOf(card) {
  if (!isOpen(card)) return [];
  if (card.querySelector(".days")) return [[["1", "…"], "day"]];
  return [...(card.querySelector(".options .answer") ? [[["1", "…"], "choose"]] : []), [["↵"], "send"], [["E"], "later"], [["N"], "note"], ...(card.querySelector("img") ? [[["Z"], "enlarge"]] : [])];
}
/**
 * `leave`: what Escape does when nothing on the card is open.
 * With `scope` (a full-access root) only keys inside it count. T3-forge's modal shield stops keydown on window
 * before drawn modals see it (without preventDefault), so keys not seen on keydown also run once on keyup.
 */
export function answerByKeys({ card, rest, leave, move, scope = null, enlarge: zoomIn = enlarge }) {
  const modalScope = scope && scope.closest ? scope.closest("[data-mod-modal]") : null, popup = modalScope ? scope.closest('[data-slot="dialog-popup"]') ?? modalScope : null;
  const target = modalScope ? document : scope ?? window, handledOnDown = new Set();
  const inside = (node) => !scope || (node && scope.contains(node)) || (modalScope && node && (node === document.body || node === document.documentElement || (popup && popup.contains(node))));
  const handle = (event, key) => {
    if (event.isComposing) return false;
    const liveCard = scope?.querySelector("main .card:not([hidden]), .card:not([hidden])"), one = liveCard ?? card(), field = event.target?.closest?.("textarea, input:not([type=hidden]), [contenteditable=true]"), days = one?.querySelector(".days");
    const use = () => { event.preventDefault(); event.stopPropagation(); };
    const confirm = one?.querySelector(".close-confirm");
    if (key === "escape") {
      use();
      if (confirm) return confirm.querySelector(".close-cancel")?.click();
      if (field) return rest();
      if (days) return one.querySelector("[aria-expanded=true]")?.click();
      return leave();
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && key === "enter" && isOpen(one) && !confirm) {
      const send = one.querySelector(".send:not([disabled])");
      if (send) { use(); send.click(); return true; }
    }
    if (field || event.metaKey || event.ctrlKey || event.altKey) return false;
    if (confirm) return false;
    if (key === "arrowdown" || key === "arrowup") { use(); move(key === "arrowdown" ? 1 : -1); return true; }
    if (!isOpen(one)) return false;
    if (/^[1-9]$/.test(key)) {
      const choice = (days ? days.querySelectorAll("button:not([hidden])") : one.querySelectorAll(".options .answer"))[Number(key) - 1];
      if (choice && (days || choice.getAttribute("aria-pressed") !== "true")) { use(); choice.click(); return true; }
      return false;
    }
    if (key === "enter" && !event.target?.closest?.("button")) { use(); const send = one.querySelector(".send, .whole"); if (!send) globalThis.t3?.writingBox?.send(); else if (!send.disabled) send.click(); return true; }
    if (key === "e") { use(); (one.querySelector(".top .postpone-toggle") ?? one.querySelector(".answer[aria-expanded]"))?.click(); return true; }
    if (key === "n") { use(); const own = one.querySelector(".words"); if (own) own.focus(); else globalThis.t3?.writingBox?.focus(); return true; }
    if (key === "z") { use(); const image = pictureAt(event.target, one); if (image) zoomIn(image); return true; }
    return false;
  };
  const onDown = (event) => {
    if (!inside(event.target)) return;
    const key = event.key.toLowerCase();
    if (handle(event, key)) handledOnDown.add(key);
  };
  const onUp = (event) => {
    if (!inside(event.target)) return;
    const key = event.key.toLowerCase();
    if (handledOnDown.has(key)) { handledOnDown.delete(key); return; }
    if (key === "escape" || key === "enter" || key === "tab") return; // native keys handled on keydown
    handle(event, key);
  };
  target.addEventListener("keydown", onDown, true);
  target.addEventListener("keyup", onUp, true);
  return () => { target.removeEventListener("keydown", onDown, true); target.removeEventListener("keyup", onUp, true); };
}
