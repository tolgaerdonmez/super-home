import { makeDeck } from "./deck.js";

const INBOX_MARKUP = "<p id=\"notice\" class=\"notice warning problem\" role=\"alert\" hidden></p>\n<div id=\"filter\"><div id=\"agents\" class=\"tabs\" role=\"group\" aria-label=\"Superagent\"></div><span class=\"space\"></span><button id=\"settings\" class=\"ghost square tiny\" popovertarget=\"times\"></button><div id=\"times\" class=\"menu\" role=\"menu\" popover></div><button id=\"cards\" class=\"ghost square tiny\" hidden></button><button id=\"large\" class=\"ghost square tiny\"></button></div>\n<main></main>\n<section id=\"deck\" hidden></section>";

export function mountInbox(root, bridge) {
  root.innerHTML = INBOX_MARKUP;
  const view = bridge.makeView("panel");
  const { button, cardOf, day, el, face, finishedOnes, icon, inOrder, isBegun, mdInto, onChange, placeIn, put, reopened, say, short, who } = view;
  /** A phone, upright or on its side, held in the hand: there one superagent's decisions lie on a pile. */
  const isPhone = matchMedia("(pointer: coarse) and (max-width: 767px), (pointer: coarse) and (max-height: 500px)");
  const deck = makeDeck({ box: root.querySelector("#deck"), toList: () => deal(false), right: "send", view, leave: () => bridge.close() });
  function deal(isOn, first = null) {
    root.classList.toggle("dealt", isOn);
    // The answers of a card are seen at once, so a note has only its pen.
    face.tight = isOn;
    if (isOn) deck.open({ belongs: belongs(only), title: only.startsWith("t3:") ? say().thisThread : only || say().all, first }); else deck.close();
    draw();
  }
  let savedUi = {}; try { savedUi = JSON.parse(sessionStorage.getItem(`decisions:inbox-ui:${bridge.persistPrefix}`) || "{}"); } catch {}
    let state = { decisions: [], answered: {}, broken: 0, lost: false, leads: {}, askers: {} }, only = "", from = null, loaded = false;
  /** The one card that is open. The others are rows: a press opens one in its place and folds the one before. */
  let current = savedUi.current ?? null, undoing = null, isFirst = savedUi.current === undefined || savedUi.current === "", show = null;
  const list = el("ol", "inbox"), DAY = 864e5, items = new Map(); // id → its place in the list
  /** T3 Code keeps what stands in a field, so the open card is the same one when this page starts again. */
  const kept = Object.assign(el("input"), { id: `${bridge.idPrefix}open`, hidden: true });
  root.append(kept);
  kept.oninput = (event) => { if (event.detail === "own" || !kept.value) return; current = kept.value; isFirst = false; if (loaded) draw(); };
  function keep() { try { sessionStorage.setItem(`decisions:inbox-ui:${bridge.persistPrefix}`, JSON.stringify({ current: current ?? "", only })); } catch {} if (kept.value === (current ?? "")) return; kept.value = current ?? ""; kept.dispatchEvent(new CustomEvent("input", { bubbles: true, detail: "own" })); }
  /** Opens a card, or folds all. What was pressed stays under the pointer, though one above it folds. */
  function open(id, pressed = id) {
    const top = items.get(pressed)?.getBoundingClientRect().top;
    current = id; isFirst = false;
    draw();
    const item = items.get(pressed);
    if (!item) return;
    if (top !== undefined) scrollBy(0, item.getBoundingClientRect().top - top);
    see(item);
    (id ? item.querySelector(".fold") : item.querySelector(".ask"))?.focus({ preventScroll: true });
  }
  const see = (item) => item.scrollIntoView({ block: item.offsetHeight > innerHeight ? "start" : "nearest" });
  face.fold = (id) => { if (!deck.isOpen) open(null, id); };
  /** A decision's place: its row, or the card itself when it is open or just answered. The folded card stays in the page, with what was begun in it. */
  function itemOf(d, isDone, place) {
    const item = items.get(d.id) ?? el("li"), card = cardOf(d, state, place), isOpen = d.id === current && !isDone;
    items.set(d.id, item);
    const from = JSON.stringify([d.question, d.urgent, d.due, d.thread?.at?.(-1)?.from, who(d), isBegun(d.id), place, say().locale, new Date().toDateString()]);
    let row = item.querySelector(":scope > .ask");
    if (row?.dataset.from !== from) {
      const had = row !== null && row === document.activeElement, about = el("span"), more = el("small");
      row = button("row ask", null, () => open(d.id));
      row.dataset.from = from;
      row.setAttribute("aria-expanded", "false");
      more.append(...[
        d.urgent && el("b", "soon", say().urgent), d.due && el("span", day(d.due) - Date.now() < 3 * DAY ? "soon" : "", short(d.due)), el("span", "", who(d)), place && el("span", "", place),
        d.thread?.at?.(-1)?.from === "agent" && el("span", "new", say().replied), isBegun(d.id) && el("span", "new", say().begun),
      ].filter(Boolean));
      about.append(mdInto(el("span", "question"), d.question, { inline: true }), more);
      row.append(about, icon("chevron-down"));
      if (had) queueMicrotask(() => row.focus({ preventScroll: true }));
    }
    row.hidden = isOpen || isDone;
    card.hidden = !isOpen && !isDone;
    put(item, [row, card]);
    return item;
  }
  // Cards answered here stay for a while, also in what is left out.
  const askers = {};

  function nothing() { const box = el("div", "empty"); box.append(icon("clipboard-list"), el("p", "", say().waitingHere)); return box; }
  /** "": all. An agent: its own and its workers'. "t3:<thread>": what this worker asked. */
  const belongs = (whose) => (d) => !whose || (whose.startsWith("t3:") ? `t3:${askers[d.id]}` === whose : d.agent === whose);

  function draw() {
    root.lang = say().locale;
    if (deck.isOpen) return void (loaded && deck.draw(state));
    const { decisions, broken, lost } = state, finished = new Map(finishedOnes().map((d) => [d.id, d])), all = [...decisions.filter((d) => !finished.has(d.id)), ...finished.values()], ofWorker = all.find((d) => only.startsWith("t3:") && `t3:${askers[d.id]}` === only);
    // Opened from a thread, its part stays chosen when nothing in it waits any more.
    const names = [...new Set([...all.map((d) => d.agent), ...(only && !only.startsWith("t3:") ? [only] : [])])].sort();
    const notice = root.querySelector("#notice");
    notice.textContent = lost ? say().lost : broken ? say().broken(broken) : "";
    notice.hidden = notice.textContent === "";
    const agents = root.querySelector("#agents"), drawn = JSON.stringify([names, only, ofWorker?.worker, decisions.map((d) => [d.agent, askers[d.id]]), say().locale]);
    if (agents.dataset.from !== drawn) {
      agents.dataset.from = drawn;
      agents.replaceChildren(...(names.length < 2 && !only ? [] : ["", ...names, ...(only.startsWith("t3:") ? [only] : [])]).map((name) => {
        const one = button("", `${name.startsWith("t3:") ? (ofWorker?.worker ?? say().thisThread) : name || say().all} ${decisions.filter(belongs(name)).length}`, () => { only = name; draw(); });
        one.setAttribute("aria-pressed", String(name === only));
        return one;
      }));
    }
    const large = root.querySelector("#large");
    if (large.dataset.tip !== say().inWindow) { large.replaceChildren(icon("app-window")); large.dataset.tip = say().inWindow; large.setAttribute("aria-label", say().inWindow); }
    const cards = root.querySelector("#cards");
    cards.hidden = !isPhone.matches || decisions.filter(belongs(only)).length === 0;
    if (cards.dataset.tip !== say().deck.asCards) { cards.replaceChildren(icon("layers")); cards.dataset.tip = say().deck.asCards; cards.setAttribute("aria-label", say().deck.asCards); }
    drawTimes();
    const shown = inOrder(all.filter(belongs(only)), state), waits = shown.filter((d) => !finished.has(d.id));
    // Answered or put off here: on to the next that waits. Taken back: it is the open one again.
    const answered = finished.has(current) ? shown.findIndex((d) => d.id === current) : -1, isNext = answered >= 0;
    if (isNext) current = [...shown.slice(answered + 1), ...shown.slice(0, answered)].find((d) => !finished.has(d.id))?.id ?? null;
    if (undoing && waits.some((d) => d.id === undoing)) { current = undoing; undoing = null; }
    // A single one needs no row.
    if (loaded && isFirst) { isFirst = false; if (waits.length === 1) current = waits[0].id; }
    for (const id of [...items.keys()]) if (!all.some((d) => d.id === id)) items.delete(id);
    put(list, shown.map((d) => itemOf(d, finished.has(d.id), placeIn(d, shown))));
    put(root.querySelector("main"), shown.length > 0 ? [list] : [nothing()]);
    if (loaded) keep();
    if (isNext && current) {
      const item = items.get(current), card = item.querySelector(".card");
      see(item);
      // The button that was pressed is gone. On the card itself, so a second Enter answers nothing.
      if (document.hasFocus() && document.activeElement === root) { card.tabIndex = -1; card.focus({ preventScroll: true }); }
    }
  }
  // Which card is taken back: its button says it before the answer is gone.
  list.addEventListener("click", (event) => { if (event.target.closest(".done button")) undoing = [...items].find(([, item]) => item.contains(event.target))?.[0] ?? null; }, true);
  // T3 Code gives a folded card its text back: its row says so.
  list.addEventListener("input", (event) => { if (event.target.closest("li > .card")?.hidden) draw(); });
  /** For how long a new decision shows itself above the writing box. */
  function drawTimes() {
    const box = root.querySelector("#times"), gear = root.querySelector("#settings"), from = JSON.stringify([show, say().locale]);
    gear.hidden = show === null;
    if (show === null || box.dataset.from === from) return;
    box.dataset.from = from;
    gear.replaceChildren(icon("settings"));
    gear.title = say().settings;
    gear.setAttribute("aria-label", say().settings);
    box.setAttribute("aria-label", say().showNew);
    box.replaceChildren(el("small", "", say().showNew), ...show.choices.map((seconds) => {
      const one = button("", null, () => { box.hidePopover(); void bridge.io.call("show", { seconds }); }), mark = icon("check");
      mark.style.visibility = seconds === show.seconds ? "" : "hidden";
      one.append(mark, seconds === 0 ? say().never : say().forSeconds(seconds));
      one.setAttribute("role", "menuitemradio");
      one.setAttribute("aria-checked", String(seconds === show.seconds));
      return one;
    }));
  }
  const offShow = bridge.onShow((next) => { show = next; drawTimes(); });
  root.querySelector("#cards").onclick = () => deal(true);
  root.querySelector("#large").onclick = () => bridge.open("modal");
  onChange(draw);
  const offContext = bridge.onContext(draw);
  // From the line above a writing box: that thread's part. From the sidebar: all.
  function choose() {
    if (from === null || !state.leads) return;
    only = from.thread ? (state.leads[from.thread.threadId] ?? `t3:${from.thread.threadId}`) : "";
    const pressed = from.thread && isPhone.matches ? (from.entry ?? null) : undefined;
    from = null;
    isFirst = current === null;
    if (pressed !== undefined) deal(true, pressed); else if (deck.isOpen) deal(false);
  }
  let lastOpenAt = 0;
  const offOpen = bridge.onOpen((opened) => { lastOpenAt = Date.now(); from = opened; if (loaded) { choose(); draw(); root.scrollTo(0, 0); } });
  const offState = bridge.onState((next) => { state = next; loaded = true; Object.assign(askers, next.askers); choose(); reopened(next.decisions); draw(); });
  // The host keeps panel DOM parked while its tab is closed: coming back without a fresh line-open is a sidebar open (all).
  let wasShown = root.getBoundingClientRect().width > 0, hiddenAt = wasShown ? 0 : Date.now();
  const visibility = new ResizeObserver(() => {
    const shown = root.isConnected && root.getBoundingClientRect().width > 0;
    if (!shown) hiddenAt = Date.now();
    else if (!wasShown && lastOpenAt < hiddenAt) { only = ""; from = null; isFirst = current === null; draw(); }
    wasShown = shown;
  });
  visibility.observe(root);
  if (bridge.show()) { show = bridge.show(); drawTimes(); }
  return () => { visibility.disconnect(); offState(); offShow(); offOpen(); offContext(); deck.stop?.(); };
}
