// The window in the middle: every open decision, one at a time. The cards are those of the panel (view.js); this chooses which one is seen,
// brings the keys, and shows pictures large. Three looks to try; "look" keeps the reader's.
import { answerByKeys, keysOf } from "./keys.js";
import { icon, button, cardOf, el, enlarge, face, finishedOnes, inOrder, onChange, placeIn, put, reopened, say } from "./view.js";

const WORDS = {
  en: { title: "Decisions", all: "Show all", done: "All done", none: "Nothing is waiting for you.", sent: (n) => `${n} ${n === 1 ? "decision" : "decisions"} settled just now.`, close: "Close", list: "List", waiting: (n) => `${n} waiting`, choose: "Choose", send: "Send", move: "Previous, next", later: "Postpone", note: "Note", enlarge: "Large", day: "Choose a day", lookName: "Look", looks: { list: "List", single: "One decision", stage: "Large picture" }, noDate: "no date" },
  tr: { title: "Kararlar", all: "Tümünü göster", done: "Hepsi bu kadar", none: "Seni bekleyen karar yok.", sent: (n) => `Az önce ${n} karar tamamlandı.`, close: "Kapat", list: "Liste", waiting: (n) => `${n} bekliyor`, choose: "Seç", send: "Gönder", move: "Önceki, sonraki", later: "Ertele", note: "Not yaz", enlarge: "Büyüt", day: "Gün seç", lookName: "Görünüm", looks: { list: "Liste solda", single: "Tek karar", stage: "Büyük resim" }, noDate: "tarihsiz" },
};
face.roomy = true;
const LOOKS = ["list", "single", "stage"];
const t = () => WORDS[say().locale], $ = (selector) => document.querySelector(selector);
const main = $("main"), picturesBox = $("#pictures");

let state = null, current = null, only = null, look = "list", kept = false, from = null, finishedBefore = new Set(), listOpen = false, lastDone = null;
const askers = {}, shown = new Map(); // id → which of a card's pictures is large, when no option says it
const belongs = (d) => !only || (only.agent ? d.agent === only.agent : askers[d.id] === only.thread);
const isDone = (d) => finishedOnes().some((one) => one.id === d.id);
/** What is urgent first. An answered one keeps its place, so nothing jumps. */
function all() {
  const cards = new Map([...state.decisions, ...finishedOnes()].map((d) => [d.id, d])), mine = [...cards.values()].filter(belongs);
  return inOrder(mine, state);
}
const waiting = () => all().filter((d) => !isDone(d));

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
  document.documentElement.lang = say().locale;
  document.title = t().title;
  // One that was answered just now gives way to the next, and can be taken back from the line below.
  const finished = new Set(finishedOnes().map((d) => d.id));
  // The hub may say that it waits no more before its answer is through.
  const fresh = [...finished].find((id) => !finishedBefore.has(id));
  if (fresh) { lastDone = fresh; if (current === fresh) current = next(); main.scrollTo(0, 0); }
  finishedBefore = finished;
  if (lastDone && !finished.has(lastDone)) { current = lastDone; lastDone = null; }
  const cards = all();
  if (!cards.some((d) => d.id === current)) current = waiting()[0]?.id ?? null;
  const d = cards.find((one) => one.id === current), card = d ? cardOf(d, state, placeIn(d, cards)) : null;
  document.body.dataset.look = look;
  document.body.classList.toggle("list-open", listOpen);
  put(main, [card ?? end(cards.length)]);
  drawSide(cards);
  drawPictures(card);
  drawFoot(card);
}

function end(done) {
  const box = el("div", "end empty"), close = button("primary small", t().close, () => t3.close());
  box.append(icon("check"), el("h1", "", t().done), el("p", "", done > 0 ? t().sent(done) : t().none), close);
  return box;
}

function drawSide(cards) {
  const done = cards.filter(isDone).length;
  $("#count").replaceChildren(t().title, el("small", "", cards.length > 0 ? ` ${done} / ${cards.length}` : ""));
  $("#progress i").style.width = `${cards.length > 0 ? (done / cards.length) * 100 : 100}%`;
  for (const [name, value] of Object.entries({ "aria-label": t().title, "aria-valuenow": done, "aria-valuemax": cards.length })) $("#progress").setAttribute(name, value);
  $("#part").replaceChildren(...(only ? [el("span", "", only.agent ?? say().thisThread), button("link", t().all, () => { only = null; draw(); })] : []));
  put($("#list"), cards.map((d) => {
    const old = $(`#list [data-id="${CSS.escape(d.id)}"]`), key = JSON.stringify([d.question, d.urgent, d.due, isDone(d), say().locale]);
    const row = old?.dataset.key === key ? old : el("li");
    if (row !== old) {
      const when = [d.urgent ? say().urgent : "", d.due ? new Date(`${d.due}T12:00:00`).toLocaleDateString(say().locale, { day: "numeric", month: "long" }) : d.urgent ? "" : t().noDate].filter(Boolean).join(" · ");
      const one = button("row", null, () => go(d.id)), text = el("span");
      text.append(el("span", "asked", d.question), el("small", "", when));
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
  document.body.classList.toggle("with-pictures", images.length > 0);
  if (images.length === 0) return;
  // In the middle look the picture stands inside the card, above the options.
  const place = look === "single" ? (card.querySelector(".options") ?? card.querySelector(".box")) : null;
  if (place) { if (place.previousElementSibling !== picturesBox) place.before(picturesBox); } else if (picturesBox.parentNode !== document.body) main.before(picturesBox);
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
  $("#said").replaceChildren(...(done ? [icon("check"), el("span", "", `${done.querySelector(".result").textContent}`), ...(undo ? [button("link", undo.textContent, () => undo.click())] : [])] : []));
  const looks = $("#looks");
  looks.setAttribute("aria-label", t().lookName);
  $("#open").replaceChildren(...(look === "single" ? [listButton()] : []));
  looks.replaceChildren(...LOOKS.map((name) => {
    const one = button("", t().looks[name], () => { look = name; kept = true; listOpen = false; void t3.call("look", { look }); draw(); });
    one.setAttribute("aria-pressed", String(name === look));
    return one;
  }));
}

answerByKeys({
  card: () => main.firstElementChild, rest: () => main.focus({ preventScroll: true }), move: step,
  leave() { if (listOpen) { listOpen = false; draw(); } else void t3.close(); },
});

/** From the line above a writing box: that thread's part. From the sidebar: all. */
function open() {
  if (from === null) return;
  const thread = from.thread?.threadId;
  only = !thread ? null : state.leads?.[thread] ? { agent: state.leads[thread] } : { thread };
  from = null;
  current = null;
}
onChange(draw);
t3.onContext(draw);
t3.onOpen?.((opened) => { from = opened; if (state) { open(); draw(); } });
// Only what was kept: an echo of an earlier choice comes too late.
t3.on("look", (name) => { if (!kept && LOOKS.includes(name)) { look = name; draw(); } kept = true; });
t3.on("state", (next) => { state = next; Object.assign(askers, next.askers); open(); reopened(next.decisions); draw(); });
