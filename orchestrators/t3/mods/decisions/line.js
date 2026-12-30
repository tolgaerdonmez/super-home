// Unfolded above a thread's writing box: a short list of what waits there. A press on one opens it like a question of T3 Code's own.
// The line's "Start" begins at the first and goes from one to the next until nothing waits.
import { answerByKeys } from "./keys.js";
import { button, el, icon, makeView } from "./view.js";
import { renderMarkdown } from "./markdown.js";

const view = makeView({
  io: globalThis.t3,
  markdown: (target, text, { inline = false } = {}) => { target.innerHTML = renderMarkdown(text, { inline }); return target; },
  visualsStore: {
    add(slot, h) {
      if (!slot || !h || typeof h.attachmentId !== "string") return;
      const frame = el("iframe", "line-html");
      frame.setAttribute("sandbox", "");
      frame.setAttribute("title", h.title || "Decision visual");
      frame.style.height = `${Math.max(120, Number(h.height) || 240)}px`;
      slot.append(frame);
      t3.call("html", { attachmentId: h.attachmentId }).then((html) => { frame.srcdoc = String(html ?? ""); }, () => { frame.replaceWith(el("p", "problem", "Görsel açılamadı.")); });
    },
  },
});
const { answerOf, cardOf, face, finishedOnes, inOrder, onChange, put, reopened, say } = view;

const WORDS = {
  en: { undone: "Everything here is settled.", urgent: "Urgent", tab: "Open in the panel" },
  tr: { undone: "Buradakilerin hepsi tamam.", urgent: "Acil", tab: "Sağda aç" },
};
const t = () => WORDS[say().locale], $ = (selector) => document.querySelector(selector), main = $("main");
const REST_MS = 8000;

let lastThread = null;
const rawLineOpen = t3.open.bind(t3);
t3.open = (input) => {
  const place = typeof input === "string" ? input : input?.place;
  if (place === "panel" || place === "page") {
    const thread = (typeof input === "object" && input?.thread) || lastThread;
    (window.top || window.parent).postMessage({ __decisionsOpen: place, thread }, "*");
  }
  return rawLineOpen(input);
};
if (t3.writingBox) face.field = false;
face.tight = true;
let state = null, thread, current = null, chosen = false, last = null, before = new Set(), ending;
/** From "Start" until the reader asks for the list: the ids in their order. An answered one keeps its place, so the count tells how far it is. */
let round = null;
/** The new decision this showed itself for, until it is drawn. */
let shows = null;
/** An edit of this mod starts the page again. The card stays the open one then, or the rest of what the reader is writing about it would go to the agent. */
const kept = Object.assign(el("input"), { id: "open", hidden: true }), AGAIN_MS = 4000;
let again = null;
document.body.append(kept);
function keep() { kept.value = current ? JSON.stringify({ current, round, at: Date.now() }) : ""; kept.dispatchEvent(new CustomEvent("input", { bubbles: true, detail: "own" })); }
function restore() { if (!again || Date.now() - again.at > AGAIN_MS) return false; ({ current, round } = again); chosen = true; return true; }
kept.oninput = (event) => { if (event.detail === "own") return; try { again = JSON.parse(kept.value); } catch { return; } if (restore()) draw(); };
setInterval(() => { if (current) keep(); }, 1000);
const askers = {};
/** Without a thread the line named an urgent one, of whomever. */
const belongs = (d) => (!thread ? d.urgent : state.leads[thread] ? d.agent === state.leads[thread] : askers[d.id] === thread);
function waiting() {
  return inOrder(state.decisions.filter(belongs), state);
}
/** The next of the round that still waits. */
function next(from, open) {
  const at = round.indexOf(from);
  return [...round.slice(at + 1), ...round.slice(0, Math.max(0, at))].find((id) => open.some((d) => d.id === id)) ?? null;
}
function list() { round = null; show(null); }
function show(id) { current = id; chosen = true; draw(); main.focus({ preventScroll: true }); scrollTo(0, 0); }

function draw() {
  if (!state || thread === undefined) return;
  document.documentElement.lang = say().locale;
  const finished = new Set(finishedOnes().map((d) => d.id)), fresh = [...finished].find((id) => !before.has(id));
  if (fresh) { last = fresh; if (current === fresh && !round) current = null; chosen = false; }
  if (last && !finished.has(last)) { if (state.decisions.some((one) => one.id === last)) current = last; last = null; }
  before = finished;
  const open = waiting().filter((d) => !finished.has(d.id));
  if (round) round.push(...open.map((d) => d.id).filter((id) => !round.includes(id)));
  if (shows && open.some((d) => d.id === shows)) { current = shows; shows = null; }
  if (current && !open.some((d) => d.id === current)) { current = round ? next(current, open) : null; if (round) scrollTo(0, 0); }
  if (round && !current) current = next(null, open);
  // A single one needs no list.
  if (!current && open.length === 1 && !last && !chosen) current = open[0].id;
  const d = open.find((one) => one.id === current);
  put(main, d ? [cardOf(d, state)] : open.length > 0 ? [listOf(open)] : [el("p", "gone", t().undone)]);
  const done = last && finishedOnes().find((one) => one.id === last), card = done && cardOf(done, state), undo = card?.querySelector("button");
  $("#said").replaceChildren(...(card ? [icon("check"), el("span", "", `${done.question} ${card.querySelector(".result").textContent}`), ...(undo ? [button("link", undo.textContent, () => undo.click())] : [])] : []));
  $("#more").replaceChildren(...(open.length > 0 && !d ? [button("link", t().tab, async () => { await t3.open("panel"); await t3.close(); })] : []));
  askBelow(d ?? null, open);
  keep();
  // Nothing waits any more: time to take it back, then the line goes.
  clearTimeout(ending);
  if (open.length === 0) ending = setTimeout(() => t3.close(), REST_MS);
}
/** T3 Code's writing box is where the answer is written and sent, as for its own questions. While T3 Code needs it itself, the card has a field. */
let asked = "null";
function askBelow(d, open) {
  if (!t3.writingBox) return;
  // The same count from the first to the last, also for the answered ones of a round.
  const count = round ?? open.map((one) => one.id), at = d ? count.indexOf(d.id) : -1, answer = d && answerOf(main.firstElementChild);
  const question = d ? { key: d.id, options: answer?.choices ?? 0, ready: answer?.ready() ?? false, back: before_(d, open) !== null, step: at + 1, steps: count.length } : null, now = JSON.stringify(question);
  if (now === asked) return;
  asked = now;
  void t3.writingBox.take(question, {
    change(has) { if (face.field === !has) return; face.field = !has; draw(); },
    choose: (i) => answerOf(main.firstElementChild)?.choose(i),
    back() { const { d, open } = shown(); const id = d && before_(d, open); if (id) show(id); },
    async send(text, key) {
      const card = main.firstElementChild, one = key === current ? answerOf(card) : null;
      if (!one) throw new Error("This decision isn't open any more");
      if (!(await one.send(text))) throw new Error(one.problem() ?? "Not saved");
    },
  });
}
/** The one before it that still waits. */
function before_(d, open) {
  const count = round ?? open.map((one) => one.id);
  return count.slice(0, count.indexOf(d.id)).findLast((id) => open.some((one) => one.id === id)) ?? null;
}
function shown() { const open = waiting().filter((d) => !before.has(d.id)); return { open, d: open.find((one) => one.id === current) ?? null }; }
main.addEventListener("input", () => { const { d, open } = shown(); askBelow(d, open); });
// In the box a digit is a letter, so T3 Code's question shows its keys there with ⌥.
for (const type of ["focus", "blur"]) addEventListener(type, () => document.body.classList.toggle("away", type === "blur"));
function listOf(open) {
  const from = JSON.stringify([say().locale, open.map((d) => [d.id, d.question, d.urgent, d.due, d.options.map((o) => o.label)])]), old = main.firstElementChild;
  if (old?.dataset.from === from) return old;
  const list = el("ol", "rows");
  list.dataset.from = from;
  for (const d of open) {
    const row = el("li"), one = button("row", null, () => show(d.id)), text = el("span", "", d.question);
    if (d.urgent) one.append(el("span", "soon", t().urgent));
    one.append(text, el("small", "", d.due ? new Date(`${d.due}T12:00:00`).toLocaleDateString(say().locale, { day: "numeric", month: "short" }) : ""), icon("chevron-right"));
    row.append(one);
    list.append(row);
  }
  return list;
}

answerByKeys({
  card: () => main.querySelector(".card"), rest: () => main.focus({ preventScroll: true }),
  leave: () => (current && waiting().length > 1 ? list() : void t3.close()),
  move(by) {
    const rows = [...main.querySelectorAll(".rows button")];
    if (rows.length > 0) return rows[(rows.indexOf(document.activeElement) + by + rows.length) % rows.length].focus();
    const open = waiting().filter((d) => !before.has(d.id)), at = open.findIndex((d) => d.id === current);
    if (open.length > 0) show(open[(at + by + open.length) % open.length].id);
  },
});
onChange(draw);
t3.onContext(draw);
t3.onOpen((opened) => { lastThread = opened.thread ?? null; thread = opened.thread?.threadId ?? null; current = null; chosen = false; round = opened.action ? [] : null; shows = opened.show ?? null; restore(); draw(); });
t3.on("state", (next) => { state = next; Object.assign(askers, next.askers); reopened(next.decisions, next.answered, next.postponed, next.lost); draw(); });
