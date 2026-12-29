import { answerByKeys, keysOf } from "./keys.js";

export const FOCUS_MARKUP = "<nav id=\"filters\">\n  <div id=\"agents\" class=\"tabs\" role=\"group\"></div>\n  <div id=\"status\" class=\"segmented\" role=\"group\"></div>\n  <div id=\"when\" class=\"segmented\" role=\"group\"></div>\n  <div id=\"find\">\n    <input id=\"search\" type=\"search\" class=\"small\" autocomplete=\"off\" spellcheck=\"false\">\n    <button id=\"clear-search\" class=\"ghost square tiny\" type=\"button\" hidden></button>\n  </div>\n  <button id=\"clear-filters\" class=\"ghost tiny\" type=\"button\" hidden></button>\n  <span id=\"matches\" class=\"quiet\" role=\"status\"></span>\n</nav>\n<aside id=\"side\">\n  <header><h2 id=\"count\"></h2><div id=\"progress\" class=\"progress\" role=\"progressbar\" aria-valuemin=\"0\"><i></i></div></header>\n  <ol id=\"list\" class=\"rows\"></ol>\n</aside>\n<section id=\"pictures\" hidden><div id=\"big\"></div><div id=\"small\"></div></section>\n<main tabindex=\"-1\"></main>\n<footer class=\"keys\"><div id=\"keys\"></div><span id=\"said\" role=\"status\"></span><span id=\"open\"></span><span id=\"looks\" class=\"segmented\" role=\"group\"></span></footer>";

export function mountFocus(root, bridge) {
  root.innerHTML = FOCUS_MARKUP;
  const view = bridge.makeView("modal");
  const { icon, button, cardOf, el, enlarge, face, finishedOnes, inOrder, mdInto, onChange, placeIn, put, reopened, say, who } = view;
  const WORDS = {
    en: { title: "Decisions", all: "Show all", done: "All done", none: "Nothing is waiting for you.", sent: (n) => `${n} ${n === 1 ? "decision" : "decisions"} settled just now.`, close: "Close", list: "List", waiting: (n) => `${n} waiting`, choose: "Choose", send: "Send", move: "Previous, next", later: "Postpone", note: "Note", enlarge: "Large", day: "Choose a day", lookName: "Look", looks: { list: "List", single: "One decision", stage: "Large picture" }, noDate: "no date" },
    tr: { title: "Kararlar", all: "Tümünü göster", done: "Hepsi bu kadar", none: "Seni bekleyen karar yok.", sent: (n) => `Az önce ${n} karar tamamlandı.`, close: "Kapat", list: "Liste", waiting: (n) => `${n} bekliyor`, choose: "Seç", send: "Gönder", move: "Önceki, sonraki", later: "Ertele", note: "Not yaz", enlarge: "Büyüt", day: "Gün seç", lookName: "Görünüm", looks: { list: "Liste solda", single: "Tek karar", stage: "Büyük resim" }, noDate: "tarihsiz" },
  };
  face.roomy = true;
  const LOOKS = ["list", "single", "stage"];
  const t = () => WORDS[say().locale], w = () => say(), $ = (selector) => root.querySelector(selector);
  const main = $("main"), picturesBox = $("#pictures");
  const agentsBox = $("#agents"), statusBox = $("#status"), whenBox = $("#when"), matchesBox = $("#matches");
  const searchInput = $("#search"), clearSearch = $("#clear-search"), clearFiltersButton = $("#clear-filters");

  let state = null, current = null, look = bridge.look() || "list", kept = false, from = null, finishedBefore = new Set(), listOpen = false, lastDone = null;
  let scope = "", status = "waiting", urgency = "all", query = "";
  const askers = {}, shown = new Map(); // id → which of a card's pictures is large, when no option says it
  const norm = (value) => String(value ?? "").replace(/[İIı]/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const isDone = (d) => finishedOnes().some((one) => one.id === d.id);
  const matchesScope = (d, sc = scope) => !sc || (sc.startsWith("agent:") ? d.agent === sc.slice(6) : askers[d.id] === sc.slice(7));
  const matchesStatus = (d) => status === "all" || !isDone(d);
  const matchesWhen = (d) => urgency === "all" || (urgency === "urgent" ? d.urgent === true : urgency === "dated" ? !d.urgent && Boolean(d.due) : !d.urgent && !d.due);
  function searchable(d) {
    return [d.question, d.why, d.agent, d.worker, who(d), state.asked?.[d.id]?.task,
      ...(d.options ?? []).flatMap((o) => [o.label, o.detail]),
      ...(d.review ?? []).flatMap((item) => [item.question, ...item.options.flatMap((o) => [o.label, o.detail])]),
      ...(d.files ?? []), ...(d.thread ?? []).map((line) => line.text)].filter(Boolean).join(" ");
  }
  const matchesQuery = (d) => !query || norm(searchable(d)).includes(query);
  /** Every decision there is, in the order that keeps an answered one in its place. */
  function unfiltered() {
    const cards = new Map([...state.decisions, ...finishedOnes()].map((d) => [d.id, d]));
    return inOrder([...cards.values()], state);
  }
  /** What the filter bar and the status let through. */
  const all = () => unfiltered().filter((d) => matchesScope(d) && matchesStatus(d) && matchesWhen(d) && matchesQuery(d));
  const waiting = () => all().filter((d) => !isDone(d));
  const narrowed = () => scope !== "" || urgency !== "all" || query !== "";
  function clearFilters() {
    scope = ""; status = "waiting"; urgency = "all"; query = ""; searchInput.value = "";
    draw(); main.focus({ preventScroll: true });
  }

  function go(id) { current = id; listOpen = false; draw(); main.focus({ preventScroll: true }); main.scrollTo(0, 0); }
  function step(by) {
    const cards = all(), at = cards.findIndex((d) => d.id === current);
    if (cards.length > 0) go(cards[(at + by + cards.length) % cards.length].id);
  }
  /** The one after this that still waits. */
  function next() {
    const cards = all(), at = cards.findIndex((d) => d.id === current);
    return [...cards.slice(at + 1), ...cards.slice(0, Math.max(0, at))].find((d) => !isDone(d))?.id ?? null;
  }

  function draw() {
    if (!state) return;
    root.lang = say().locale;
    // One that was answered just now gives way to the next, and can be taken back from the line below.
    const finished = new Set(finishedOnes().map((d) => d.id));
    // The hub may say that it waits no more before its answer is through.
    const fresh = [...finished].find((id) => !finishedBefore.has(id));
    if (fresh) { lastDone = fresh; if (current === fresh) current = next(); main.scrollTo(0, 0); }
    finishedBefore = finished;
    if (lastDone && !finished.has(lastDone)) { if (state.decisions.some((one) => one.id === lastDone)) { current = lastDone; main.scrollTo(0, 0); } lastDone = null; }
    const cards = all();
    if (!cards.some((d) => d.id === current)) current = waiting()[0]?.id ?? null;
    const d = cards.find((one) => one.id === current), card = d ? cardOf(d, state, placeIn(d, cards)) : null;
    root.dataset.look = look;
    root.classList.toggle("list-open", listOpen);
    const settled = unfiltered().filter((one) => matchesScope(one) && matchesWhen(one) && matchesQuery(one) && isDone(one)).length;
    put(main, [card ?? (cards.length === 0 && narrowed() ? noMatches() : end(settled))]);
    drawFilters(cards);
    drawSide(cards);
    drawPictures(card);
    drawFoot(card);
  }

  function end(done) {
    const box = el("div", "end empty"), close = button("primary small", t().close, () => bridge.close());
    box.append(icon("check"), el("h1", "", t().done), el("p", "", done > 0 ? t().sent(done) : t().none), close);
    return box;
  }
  function noMatches() {
    const box = el("div", "end empty");
    box.append(icon("search"), el("h1", "", w().noMatches), el("p", "", w().noMatchesHint), button("primary small", w().clearFilters, clearFilters), button("ghost small", t().close, () => bridge.close()));
    return box;
  }

  /** The superagent tabs: All and each one present, with the counts under the other filters. */
  function agentEntries(words) {
    const others = unfiltered().filter((d) => matchesStatus(d) && matchesWhen(d) && matchesQuery(d)), counts = new Map();
    for (const d of others) counts.set(d.agent, (counts.get(d.agent) ?? 0) + 1);
    const names = new Set([...unfiltered().map((d) => d.agent), ...(scope.startsWith("agent:") ? [scope.slice(6)] : [])]);
    const entries = [["", words.all, others.length], ...[...names].sort().map((name) => [`agent:${name}`, name, counts.get(name) ?? 0])];
    if (scope.startsWith("thread:")) entries.push([scope, words.thisThread, others.filter((d) => matchesScope(d, scope)).length]);
    return entries;
  }
  function drawAgents(words) {
    const entries = agentEntries(words), key = JSON.stringify(entries), focused = document.activeElement?.closest?.("#agents button")?.dataset.scope;
    if (agentsBox.dataset.key !== key) {
      agentsBox.dataset.key = key;
      agentsBox.replaceChildren(...entries.map(([value, label, count]) => {
        const one = button("", `${label} ${count}`, () => { scope = value; draw(); });
        one.dataset.scope = value;
        return one;
      }));
      if (focused !== undefined) agentsBox.querySelector(`[data-scope="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
    for (const one of agentsBox.children) one.setAttribute("aria-pressed", String(one.dataset.scope === scope));
  }
  function drawSegments(box, entries, value, onPick) {
    const key = JSON.stringify(entries);
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...entries.map(([option, label]) => {
        const one = button("", label, () => onPick(option));
        one.dataset.value = option;
        return one;
      }));
    }
    for (const one of box.children) one.setAttribute("aria-pressed", String(one.dataset.value === value));
  }
  function drawFilters(cards) {
    const words = w(), total = unfiltered().length;
    $("#filters").setAttribute("aria-label", words.filters);
    agentsBox.setAttribute("aria-label", words.agentScope);
    statusBox.setAttribute("aria-label", words.status);
    whenBox.setAttribute("aria-label", words.when);
    searchInput.setAttribute("aria-label", words.search);
    searchInput.placeholder = words.searchHint;
    clearSearch.setAttribute("aria-label", words.clearSearch);
    clearSearch.title = words.clearSearch;
    if (clearSearch.dataset.locale !== words.locale) { clearSearch.dataset.locale = words.locale; clearSearch.replaceChildren(icon("x")); }
    clearSearch.hidden = query === "";
    clearFiltersButton.textContent = words.clearFilters;
    clearFiltersButton.hidden = !narrowed();
    matchesBox.textContent = total > 0 ? words.showing(cards.length, total) : "";
    drawAgents(words);
    drawSegments(statusBox, [["waiting", words.waiting], ["all", words.all]], status, (value) => { status = value; draw(); });
    drawSegments(whenBox, [["all", words.all], ["urgent", words.urgent], ["dated", words.dated], ["undated", words.undated]], urgency, (value) => { urgency = value; draw(); });
  }

  function drawSide(cards) {
    const scoped = unfiltered().filter((d) => matchesScope(d)), done = scoped.filter(isDone).length, total = scoped.length;
    $("#count").replaceChildren(t().title, el("small", "", total > 0 ? ` ${done} / ${total}` : ""));
    $("#progress i").style.width = `${total > 0 ? (done / total) * 100 : 100}%`;
    for (const [name, value] of Object.entries({ "aria-label": t().title, "aria-valuenow": done, "aria-valuemax": total })) $("#progress").setAttribute(name, value);
    put($("#list"), cards.map((d) => {
      const old = $(`#list [data-id="${CSS.escape(d.id)}"]`), key = JSON.stringify([d.question, d.urgent, d.due, isDone(d), say().locale]);
      const row = old?.dataset.key === key ? old : el("li");
      if (row !== old) {
        const when = [d.urgent ? say().urgent : "", d.due ? new Date(`${d.due}T12:00:00`).toLocaleDateString(say().locale, { day: "numeric", month: "long" }) : d.urgent ? "" : t().noDate].filter(Boolean).join(" · ");
        const one = button("row", null, () => go(d.id)), text = el("span");
        text.append(mdInto(el("span", "asked"), d.question, { inline: true }), el("small", "", when));
        one.append(icon(isDone(d) ? "circle-check" : d.urgent ? "circle-alert" : "circle"), text);
        row.append(one);
        row.className = [isDone(d) ? "done" : "", d.urgent ? "urgent" : ""].join(" ");
        Object.assign(row.dataset, { id: d.id, key });
        old?.replaceWith(row);
      }
      if (d.id === current) row.firstChild.setAttribute("aria-current", "true"); else row.firstChild.removeAttribute("aria-current");
      return row;
    }));
    $('#list [aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }

  const watched = new WeakSet();
  /** In two of the looks one picture stands large: of the chosen option, or the one the reader looks at. */
  function drawPictures(card) {
    const images = card && look !== "list" ? [...card.querySelectorAll(":scope > img, .answer img")] : [];
    if (card && !watched.has(card)) {
      watched.add(card);
      card.addEventListener("load", () => drawPictures(main.firstElementChild === card ? card : null), true);
      card.addEventListener("click", () => drawPictures(card));
    }
    picturesBox.hidden = images.length === 0;
    root.classList.toggle("with-pictures", images.length > 0);
    if (images.length === 0) return;
    // In the middle look the picture stands inside the card, above the options.
    const place = look === "single" ? (card.querySelector(".options") ?? card.querySelector(".box")) : null;
    if (place) { if (place.previousElementSibling !== picturesBox) place.before(picturesBox); } else if (picturesBox.parentNode !== root) main.before(picturesBox);
    const optionOf = (image) => image.closest(".answer"), chosen = images.find((image) => optionOf(image)?.getAttribute("aria-pressed") === "true");
    const large = chosen ?? images[shown.get(current) ?? -1] ?? images.find((image) => optionOf(image)?.querySelector(".recommended")) ?? images[0];
    const copy = (image) => Object.assign(el("img"), { src: image.src, alt: image.alt || optionOf(image)?.querySelector(".label")?.textContent || "" });
    if ($("#big").firstChild?.src !== large.src) $("#big").replaceChildren(...(large.src ? [copy(large)] : []));
    $("#big").onclick = (event) => { event.stopPropagation(); enlarge(large); };
    const small = images.map((image, i) => {
      const one = button("choice", null, () => { shown.set(current, i); const option = optionOf(image); if (option && option.getAttribute("aria-pressed") !== "true") option.click(); drawPictures(card); });
      if (image.src) one.append(copy(image));
      one.setAttribute("aria-pressed", String(image === large));
      return one;
    });
    $("#small").replaceChildren(...(images.length > 1 ? small : []));
  }

  function listButton() {
    const one = button("ghost tiny", null, () => { listOpen = !listOpen; draw(); });
    one.append(icon("list"), `${t().list}, ${t().waiting(waiting().length)}`);
    return one;
  }
  function drawFoot(card) {
    const keys = [...keysOf(card).map(([names, what]) => [names, t()[what]]), [["↑", "↓"], t().move], [["Esc"], t().close]];
    $("#keys").replaceChildren(...keys.map(([names, what]) => { const one = el("span", "", ""); one.append(...names.map((name) => el("kbd", "", name)), what); return one; }));
    const last = lastDone && finishedOnes().find((d) => d.id === lastDone), done = last && last.id !== current ? cardOf(last, state) : null, undo = done?.querySelector("button");
    $("#said").replaceChildren(...(done ? [icon("check"), el("span", "", `${done.querySelector(".result").textContent}`), ...(undo ? [button("link", undo.textContent, () => { undo.click(); main.focus({ preventScroll: true }); })] : [])] : []));
    const looks = $("#looks");
    looks.setAttribute("aria-label", t().lookName);
    $("#open").replaceChildren(...(look === "single" ? [listButton()] : []));
    looks.replaceChildren(...LOOKS.map((name) => {
      const one = button("", t().looks[name], () => { look = name; kept = true; listOpen = false; void bridge.callServer("look", { look }); draw(); });
      one.setAttribute("aria-pressed", String(name === look));
      return one;
    }));
  }

  const offKeys = answerByKeys({
    card: () => main.firstElementChild, rest: () => main.focus({ preventScroll: true }), move: step,
    leave() { if (listOpen) { listOpen = false; draw(); } else void bridge.close(); },
    scope: root, enlarge,
  });

  searchInput.addEventListener("input", () => { query = norm(searchInput.value); draw(); });
  clearSearch.addEventListener("click", () => { searchInput.value = ""; query = ""; draw(); searchInput.focus(); });
  clearFiltersButton.addEventListener("click", clearFilters);

  /** From the line above a writing box: that thread's part. From the sidebar: all. */
  function open() {
    if (from === null) return;
    const thread = from.thread?.threadId;
    scope = !thread ? "" : state.leads?.[thread] ? `agent:${state.leads[thread]}` : `thread:${thread}`;
    status = "waiting"; urgency = "all"; query = ""; searchInput.value = "";
    from = null;
    current = null;
  }
  onChange(draw);
  const offContext = bridge.onContext(draw);
  const offOpen = bridge.onOpen((opened) => { from = opened; if (state) { open(); draw(); } });
  // Only what was kept: an echo of an earlier choice comes too late.
  const offLook = bridge.onLook((name) => { if (!kept && LOOKS.includes(name)) { look = name; draw(); } kept = true; });
  const offState = bridge.onState((next) => { state = next; Object.assign(askers, next.askers); open(); reopened(next.decisions, next.answered, next.postponed, next.lost); draw(); });
  root.querySelector("main")?.focus({ preventScroll: true });
  return () => { offKeys(); offState(); offLook(); offOpen(); offContext(); };
}
