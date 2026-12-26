// The keys that answer a card, in the window and above the writing box. A click works everywhere, so the tab needs none.
import { enlarge, pictureAt } from "./view.js";

const isOpen = (card) => card && !card.matches(".done, .strange, .end");
/** What the keys do on this card, for the line that names them: [[keys, what], …], `what` being a name in the page's words. */
export function keysOf(card) {
  if (!isOpen(card)) return [];
  if (card.querySelector(".days")) return [[["1", "…"], "day"]];
  return [...(card.querySelector(".options .answer") ? [[["1", "…"], "choose"]] : []), [["↵"], "send"], [["E"], "later"], [["N"], "note"], ...(card.querySelector("img") ? [[["Z"], "enlarge"]] : [])];
}
/** `leave`: what Escape does when nothing on the card is open. */
export function answerByKeys({ card, rest, leave, move }) {
  addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const one = card(), field = event.target.closest?.("textarea, input:not([type=hidden])"), days = one?.querySelector(".days"), key = event.key.toLowerCase();
    const use = () => { event.preventDefault(); event.stopPropagation(); };
    const confirm = one?.querySelector(".close-confirm");
    if (key === "escape") {
      use();
      // One step back each time: out of the note, the closing confirmation, the days, then the place. What is chosen stays.
      if (confirm) return confirm.querySelector(".close-cancel")?.click();
      if (field) return rest();
      if (days) return one.querySelector("[aria-expanded=true]")?.click();
      return leave();
    }
    if (field || event.metaKey || event.ctrlKey || event.altKey) return;
    if (confirm) return; // a card waiting for "Close" takes no answer keys or moves
    if (key === "arrowdown" || key === "arrowup") { use(); return move(key === "arrowdown" ? 1 : -1); }
    if (!isOpen(one)) return;
    if (/^[1-9]$/.test(key)) {
      const choice = (days ? days.querySelectorAll("button:not([hidden])") : one.querySelectorAll(".options .answer"))[Number(key) - 1];
      // The same number twice doesn't send: only Enter does.
      if (choice && (days || choice.getAttribute("aria-pressed") !== "true")) { use(); choice.click(); }
    }
    if (key === "enter" && !event.target.closest?.("button")) { use(); const send = one.querySelector(".send, .whole"); if (!send) void t3.writingBox.send(); else if (!send.disabled) send.click(); }
    if (key === "e") { use(); (one.querySelector(".top .postpone-toggle") ?? one.querySelector(".answer[aria-expanded]"))?.click(); }
    if (key === "n") { use(); const own = one.querySelector(".words"); if (own) own.focus(); else void t3.writingBox?.focus(); }
    if (key === "z") { use(); enlarge(pictureAt(event.target, one)); }
  }, true);
}
