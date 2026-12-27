// On a phone, from a superagent: its decisions as a pile of cards, one at a time. The cards are those of the list (view.js), so every kind of them works here,
// and an answer goes the same way and can be taken back. Here is only the pile: what lies on top, the finger that moves it, and the bar for the thumb.
import * as fallbackView from "./view.js";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** How far a card must be moved, as a part of its width. An answer needs more than skipping, and a quick flick never sends one. */
const SKIP = .25, SEND = .45, FLICK = .6;
/** `right`, what a finger to the right does: "send" the answer that stands on the card, or "back" to the one skipped before. An answer that is given is taken back by its button only. */

export function makeDeck({ box, toList, right, view = fallbackView, leave: leaveFn = null }) {
  const { button, cardOf, el, finishedOnes, icon, inOrder, isBegun, placeIn, put, say } = view;
  const words = () => say().deck, head = el("header"), name = el("b"), count = el("small"), progress = el("div", "progress"), pile = el("div", "pile"), said = el("div", "said"), bar = el("footer");
  const back = button("ghost square", null, () => leave()), list = button("ghost square", null, () => toList()), skipButton = button("skip", null, () => void skip()), sendButton = button("primary send-it", null, () => void answer());
  back.append(icon("arrow-left")); list.append(icon("list")); progress.append(el("i")); progress.setAttribute("aria-hidden", "true");
  said.setAttribute("role", "status");
  const about = el("div"); about.append(name, count);
  head.append(back, about, list); bar.append(skipButton, sendButton);
  box.append(head, progress, pile, said, bar);

  /** `skipped`: put aside until all others were seen, in that order. `last`: what can be taken back. `seen`: how many there were in this sitting. */
  let state = null, belongs = () => true, title = "", current = null, skipped = [], last = null, seen = new Set(), known = new Set(), busy = false, drag = null, wanted = null, late = 0;
  const isDone = (d) => finishedOnes().some((one) => one.id === d.id);
  const mine = () => inOrder(state.decisions.filter(belongs).filter((d) => !isDone(d)), state);
  const waits = () => mine().filter((d) => !skipped.includes(d.id));
  const top = () => pile.querySelector(".top-card"), card = () => top()?.querySelector(".card");

  /** What the bar's button would send now: the chosen answer, else the reader's own words, else what the agent recommends. */
  function ready() {
    const one = card();
    if (!one || one.matches(".strange")) return null;
    const whole = one.querySelector(".whole"), chosen = one.querySelector('.answer[aria-pressed="true"]'), send = one.querySelector(".box .send"), recommended = one.querySelector(".recommended")?.closest(".answer");
    const label = (answer) => answer.querySelector(".label").textContent;
    if (whole) return { text: whole.textContent, isWhole: true, run: () => whole.click() };
    if (chosen) return { text: label(chosen), run: () => send.click() };
    if (send && !send.disabled) return { text: words().own, run: () => send.click() };
    if (recommended) return { text: label(recommended), isRecommended: true, run: () => { recommended.click(); send.click(); } };
    return null;
  }
  function drawBar() {
    const now = ready(), hasCard = Boolean(card());
    bar.hidden = !hasCard;
    skipButton.replaceChildren(words().skip);
    sendButton.replaceChildren(el("small", "", !now || now.isWhole ? "" : now.isRecommended ? words().sendRecommended : words().send), el("span", "", now ? now.text : words().choose));
    sendButton.disabled = !now || busy;
    skipButton.disabled = busy;
  }
  const place = (element, x) => { element.style.transform = x === 0 ? "" : `translateX(${x}px) rotate(${x / 26}deg)`; };
  /** The card leaves to that side. Without movement it is simply gone. */
  async function away(element, side) {
    const from = element.style.transform || "none", to = `translateX(${side * (innerWidth + 80)}px) rotate(${side * 14}deg)`;
    element.style.transform = to;
    if (!calm.matches) await element.animate([{ transform: from }, { transform: to }], { duration: 220, easing: "cubic-bezier(.3, 0, .8, .6)" }).finished.catch(() => {});
  }
  function home(element) {
    const from = element.style.transform;
    element.style.transform = "";
    stamp(element, 0);
    if (from && !calm.matches) element.animate([{ transform: from }, { transform: "none" }], { duration: 240, easing: "cubic-bezier(.2, .9, .3, 1.2)" });
  }
  /** What letting go would do, on the card itself and in words. */
  function stamp(element, x, isFar = false) {
    const one = element.querySelector(":scope > .stamp");
    one.className = `stamp ${x > 0 ? "right" : "left"}${x > 0 && right === "send" ? " sends" : ""}${isFar ? " far" : ""}`;
    one.hidden = x === 0;
    if (x === 0) return;
    const now = ready();
    one.replaceChildren(...(x < 0 ? [icon("arrow-right"), words().skip] : right === "back" ? [icon("arrow-left"), words().before] : now ? [icon("check"), now.text] : [words().choose]));
    one.style.opacity = String(Math.min(1, Math.abs(x) / 90));
  }

  async function skip() {
    if (busy || !current) return;
    const id = current, element = top();
    busy = true; drawBar();
    await away(element, -1);
    skipped = [...skipped.filter((one) => one !== id), id];
    last = { id, skipped: true };
    busy = false; current = null;
    draw();
  }
  /** The answer is sent as the list sends it. The card is away meanwhile and comes back if that fails. */
  async function answer() {
    const now = ready();
    if (busy || !now) return;
    busy = true; drawBar();
    const element = top();
    await away(element, 1);
    now.run();
  }
  /** After an answer: gone for good, or here again with what went wrong. Called at each news, for the page saves in its own time. */
  function settle() {
    if (!busy || !current) return;
    if (finishedOnes().some((d) => d.id === current)) return;
    const d = state.decisions.find((one) => one.id === current);
    // The page may say that it waits no more before our own answer is through. If that never comes, somebody else settled it.
    if (!d) { const id = current; clearTimeout(late); late = setTimeout(() => { if (busy && current === id) { busy = false; draw(); } }, 3000); return; }
    if (cardOf(d, state, placeIn(d, mine())).querySelector(":scope > .notice.problem")) { busy = false; const element = top(); if (element) home(element); }
  }
  /** One card back: the one skipped or answered last. */
  function takeBack() {
    if (busy || !last) return;
    const { id } = last;
    if (last.skipped) { skipped = skipped.filter((one) => one !== id); current = id; last = null; return draw(); }
    const d = finishedOnes().find((one) => one.id === id), undo = d && cardOf(d, state).querySelector("button");
    if (!undo) return;
    wanted = id;
    undo.click();
  }
  /** One step back, to the superagents. Where a browser keeps that from a page inside another one, it closes. */
  function leave() { if (leaveFn) return leaveFn(); history.back(); setTimeout(() => globalThis.t3?.close(), 500); }

  function end() {
    const left = mine().length, one = el("div", "end empty"), over = button("primary", null, () => (left > 0 ? again() : leave())), done = [...seen].filter((id) => finishedOnes().some((d) => d.id === id)).length;
    over.textContent = left > 0 ? words().again(left) : words().leave;
    one.append(icon(left > 0 ? "layers" : "check"), el("h2", "", left > 0 ? words().rest(left) : words().allDone), ...(done > 0 ? [el("p", "", words().answered(done))] : []), over);
    if (left > 0) one.append(button("ghost", words().leave, leave));
    return one;
  }
  function again() { skipped = []; current = null; last = null; draw(); }

  function drawSaid() {
    const parts = [];
    if (last) {
      const d = finishedOnes().find((one) => one.id === last.id), done = d && !last.skipped ? cardOf(d, state) : null;
      if (last.skipped || last.gone) parts.push(el("span", "", last.gone ? say().gone : words().skipped));
      else if (done) { const text = el("span"); text.append(el("b", "", done.querySelector(".result").textContent), el("small", "goes")); parts.push(icon("check"), text); }
      const problem = done?.querySelector(".notice.problem");
      if (problem) parts.push(el("span", "soon", problem.textContent));
      if (last.skipped || done?.querySelector("button")) { const undo = button("ghost", say().undo, takeBack); undo.prepend(icon("undo-2")); parts.push(undo); }
    }
    const key = JSON.stringify([last, parts.map((one) => one.textContent)]);
    if (said.dataset.of !== key || parts.length === 0) { said.dataset.of = key; said.replaceChildren(...parts); }
    countDown();
  }
  /** How long the answer still waits here, in the words of the decision page. */
  function countDown() {
    const line = said.querySelector(".goes"), left = line && Math.ceil(((state.goes?.[last?.id] ?? 0) - Date.now()) / 1000);
    if (!line) return;
    const text = left > 0 ? words().goes(left) : "";
    if (line.textContent !== text) line.textContent = text;
  }
  const tick = setInterval(() => { if (state && !box.hidden && !document.hidden) countDown(); }, 1000);

  function draw() {
    if (!state || box.hidden) return;
    settle();
    const finished = new Set(finishedOnes().map((d) => d.id));
    // Answered or put off just now, by the bar, the finger or a button on the card itself.
    const fresh = [...finished].find((id) => !known.has(id) && seen.has(id));
    if (fresh) { last = { id: fresh }; if (current === fresh) current = null; busy = false; }
    if (wanted && !finished.has(wanted) && state.decisions.some((d) => d.id === wanted)) { current = wanted; skipped = skipped.filter((id) => id !== wanted); wanted = null; last = null; }
    known = finished;
    // Settled somewhere else while it lay here.
    if (!busy && current && !finished.has(current) && !state.decisions.some((d) => d.id === current)) { last = { id: current, gone: true }; current = null; busy = false; }
    // Its answer is on the way: nothing moves until that is certain.
    if (busy) return drawBar();
    const all = mine(), open = waits(), d = open.find((one) => one.id === current) ?? open[0];
    current = d?.id ?? null;
    for (const one of all) seen.add(one.id);
    const total = [...seen].filter((id) => finished.has(id) || all.some((one) => one.id === id)).length, done = total - all.length;
    name.textContent = title; count.textContent = words().waiting(all.length);
    back.setAttribute("aria-label", words().leave); list.setAttribute("aria-label", words().list);
    progress.firstChild.style.width = `${total > 0 ? done / total * 100 : 100}%`;
    if (!d) { put(pile, [end()]); pile.classList.add("over"); }
    else {
      pile.classList.remove("over");
      const old = top(), one = old?.dataset.id === d.id ? old : make(d), under = open.filter((next) => next.id !== d.id).slice(0, 2);
      const drawn = cardOf(d, state, placeIn(d, all));
      put(one.querySelector(".scroll"), [drawn]);
      // What comes next looks out below, so it is a pile and not one page.
      put(pile, [...under.map((next, n) => sheet(next, n + 1, all)).reverse(), one]);
    }
    drawSaid();
    drawBar();
  }
  /** Under it lies the next one, really, and is seen when this one is moved. */
  function sheet(d, n, all) {
    const old = pile.querySelector(`.under.n${n}`), one = old?.dataset.id === d.id ? old : el("div", `under n${n}`), scroll = one.firstChild ?? el("div", "scroll");
    one.dataset.id = d.id; one.inert = true;
    put(one, [scroll]);
    if (n === 1) put(scroll, [cardOf(d, state, placeIn(d, all))]);
    return one;
  }
  function make(d) {
    const one = el("section", "top-card"), scroll = el("div", "scroll"), mark = el("div", "stamp");
    one.dataset.id = d.id; mark.hidden = true; mark.setAttribute("aria-hidden", "true");
    one.append(scroll, mark);
    return one;
  }

  // The finger. Up and down belongs to the card's own text; only a clear way to the side moves it.
  pile.addEventListener("pointerdown", (event) => {
    if (busy || !event.isPrimary || !card() || event.target.closest("textarea, input, select") || event.clientX < 20) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, at: 0, isMoving: false, element: top(), when: performance.now(), trail: [] };
  });
  pile.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const x = event.clientX - drag.x, y = event.clientY - drag.y;
    if (!drag.isMoving) {
      if (Math.abs(y) > 10 && Math.abs(y) >= Math.abs(x)) { drag = null; return; }
      if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(y) * 1.5) return;
      drag.isMoving = true; drag.x += Math.sign(x) * 12;
      try { pile.setPointerCapture(event.pointerId); } catch { /* the finger is gone already */ }
      document.activeElement?.blur();
    }
    const far = event.clientX - drag.x, can = far < 0 || (right === "send" ? ready() !== null : right === "back" ? last?.skipped === true : false);
    drag.at = can ? far : far * .18;
    drag.trail = [...drag.trail.filter((one) => event.timeStamp - one.t < 90), { t: event.timeStamp, x: event.clientX }];
    drag.can = can;
    place(drag.element, drag.at);
    if (can || right === "send") stamp(drag.element, far, can && Math.abs(drag.at) >= drag.element.offsetWidth * (far > 0 && right === "send" ? SEND : SKIP));
  });
  const drop = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { element, at, isMoving, can, trail } = drag, wide = element.offsetWidth, first = trail[0], speed = first && event.timeStamp > first.t ? (event.clientX - first.x) / (event.timeStamp - first.t) : 0;
    drag = null;
    if (!isMoving) return;
    // The press that ends a movement chooses nothing.
    const quiet = (click) => { click.stopPropagation(); click.preventDefault(); };
    addEventListener("click", quiet, { capture: true, once: true }); setTimeout(() => removeEventListener("click", quiet, { capture: true }), 60);
    if (event.type === "pointercancel" || !can) return home(element);
    if (at < 0 && (at <= -wide * SKIP || (speed < -FLICK && at < -40))) return void skip();
    // Pulled back at the end is a change of mind.
    if (at > 0 && right === "send" && at >= wide * SEND && speed > -.2) return void answer();
    if (at > 0 && right === "back" && at >= wide * SKIP) { home(element); return takeBack(); }
    home(element);
  };
  pile.addEventListener("pointerup", drop);
  pile.addEventListener("pointercancel", drop);
  // What is chosen or written on the card stands on the bar's button.
  for (const type of ["click", "input"]) pile.addEventListener(type, () => queueMicrotask(drawBar));

  return {
    /** Opens for these decisions, with that one on top. */
    open(next) { belongs = next.belongs; title = next.title; current = next.first ?? null; skipped = []; last = null; seen = new Set(); known = new Set(finishedOnes().map((d) => d.id)); busy = false; box.hidden = false; pile.replaceChildren(); },
    close() { box.hidden = true; pile.replaceChildren(); },
    get isOpen() { return !box.hidden; },
    draw(next) { state = next; draw(); },
    begun: () => current !== null && isBegun(current),
    stop: () => clearInterval(tick),
  };
}
