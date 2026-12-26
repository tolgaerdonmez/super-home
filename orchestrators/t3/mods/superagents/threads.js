// Superagents as cards with their workers under them. T3 Code draws every other thread as always.
import { echoes } from "./echoes.js";
import { faces, poseOf } from "./face.js";
import { cleanFigures } from "./figures.js";
import { clean, LINES, parse } from "./layout.js";
import { say } from "./words.js";

const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const isMine = (thread) => thread.status === "waiting-for-you", needsLook = (thread) => isMine(thread) || thread.status === "failed";
const dot = (status) => `<i class="${status}" title="${esc(say().states[status])}"></i>`;
const { face, wake } = faces(() => t3.refresh());
/** The superagents as they stood last. */
let places = [];
/** T3 Code sends a working, settled or snoozed thread to a section at the end. A superagent stays where it was, and gets T3 Code's place again when it is back. */
function inPlace(heads) {
  const isAway = (thread) => ["working", "settled", "snoozed"].includes(thread.section), out = heads.filter((thread) => !isAway(thread)).map((thread) => thread.id), away = heads.filter(isAway).map((thread) => thread.id);
  for (const id of [...places.filter((one) => away.includes(one)), ...away.filter((one) => !places.includes(one))]) {
    const before = places.slice(0, Math.max(places.indexOf(id), 0)).findLast((one) => out.includes(one));
    out.splice(!places.includes(id) ? out.length : before ? out.indexOf(before) + 1 : 0, 0, id);
  }
  places = out;
  return heads.toSorted((a, b) => out.indexOf(a.id) - out.indexOf(b.id));
}
/** The names of the superagents as the user put them, and as they stand now, also those a filter hides. */
let order = [], standing = [];
const own = echoes();
/** Whoever is new goes to the end. */
const inMyOrder = (names) => [...order.filter((name) => names.includes(name)), ...names.filter((name) => !order.includes(name))];
let teams = [], rows = clean(null), figures = cleanFigures(null);
/** Where T3 Code's number shortcuts lead: the superagents on screen, top to bottom. */
let jumps = [];

/** How a superagent and its workers stand, in one short line. */
function summary(head, workers) {
  const count = (status) => workers.filter((worker) => worker.status === status).length;
  const parts = ["waiting-for-you", "failed", "working"].flatMap((status) => (count(status) > 0 ? [`${count(status)} ${say().states[status]}`] : []));
  // Its own state first, when it is the one that needs something.
  if (needsLook(head)) return [say().states[head.status], ...parts].join(" · ");
  return parts.join(" · ") || say().states[head.status];
}
const text = (value, name) => (value ? `<small class="cut ${name}">${esc(value)}</small>` : "");
/** T3 Code draws the icon; without one, the name stands there. */
const icon = (name, value, look) => (value ? `<small class="${look === "name" ? "cut" : "icon"}"><u data-t3="${name}">${look === "name" ? "" : esc(value)}</u>${look === "name" ? `<span>${esc(value)}</span>` : ""}</small>` : "");
/** T3 Code's buttons, pin and draft. A superagent `stays`, so T3 Code gives it the last two only. */
/** Under a finger T3 Code's pin of 12 pixels is made 44 large and unseen, and these stand where it and the pen were. threads.css shows them there only. */
const glyph = (name, paths) => `<svg class="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
const SEEN = glyph("pen", ["M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7", "M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"])
  + glyph("tack", ["M12 17v5", "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"]);
const actions = (thread) => (thread.pinned ? `<span class="pinned">${SEEN}<u data-t3="actions"></u></span>` : `<u data-t3="actions"></u>`);
const DRAW = {
  // T3 Code draws the logo; without a project, the dot stands there. The border says the state, and in words the title and the name for screen readers do.
  logo: (thread) => { const label = esc([thread.project, say().states[thread.status]].filter(Boolean).join(" · ")); return `<span class="logo ${thread.status}" role="img" aria-label="${label}" title="${label}"><u data-t3="project"><i class="${thread.status}"></i></u></span>`; },
  title: (thread) => `<strong data-t3="title">${esc(thread.title)}</strong>`,
  state: (thread, look, workers) => (look === "dot" ? dot(thread.status) : `<small class="cut state">${dot(["waiting-for-you", "failed", "working"].find((status) => [thread, ...workers].some((one) => one.status === status)) ?? "idle")}<span>${esc(summary(thread, workers))}</span></small>`),
  // As in T3 Code: a state that needs the reader stands in the place of the time, and under the mouse T3 Code's buttons do.
  // The pin and the pen of a draft stand left of the time, as in T3 Code: so all times end in one column.
  time: (thread, _look, _workers, isWorker) => `<small class="when">${actions(thread)}${isWorker && needsLook(thread) ? `<b class="${thread.status}">${esc(say().short[thread.status])}</b>` : `<b data-t3="time"></b>`}</small>`,
  harness: (thread, look) => icon("harness", thread.harness, look),
  device: (thread, look) => icon("device", thread.device, look),
  model: (thread) => text(thread.model?.replace(/^claude-/, ""), "model"), project: (thread) => text(thread.project, "project"), branch: (thread) => text(thread.branch, "branch"),
  count: (_thread, _look, workers) => (workers.length > 0 ? `<small>${esc(say().workers(workers.length))}</small>` : ""),
  waiting: (_thread, _look, workers) => { const n = workers.filter(isMine).length; return n > 0 ? `<small class="waiting-for-you">${esc(say().waiting(n))}</small>` : ""; },
  space: () => `<span class="space"></span>`,
};
/** A line with nothing in it takes no room. */
/** `fold` is a superagent's button for its workers. It stands in the last line, left of what is at the edge, so that edge is the same on every row, with workers or without. */
const lines = (row, thread, workers, isWorker, fold = "") => LINES.map((line) => {
  const drawn = row[line].map((token) => { const { id, look } = parse(token); return [id, DRAW[id](thread, look, workers, isWorker)]; });
  // Without a time the buttons stand at the end of the title's line.
  const alone = drawn.some(([id]) => id === "title") && !LINES.some((one) => row[one].some((token) => parse(token).id === "time")) ? `<small class="when alone">${actions(thread)}</small>` : "";
  if (fold && line === LINES.findLast((one) => row[one].some((token) => parse(token).id !== "space" && DRAW[parse(token).id](thread, parse(token).look, workers, isWorker) !== ""))) {
    // After what takes the free room, a space or else the title: what follows ends at the edge.
    const at = ["space", "title"].map((one) => drawn.findIndex(([id]) => id === one)).find((one) => one >= 0) ?? drawn.length - 1;
    drawn.splice(at + 1, 0, ["fold", fold]);
  }
  return drawn.some(([id, html]) => id !== "space" && html !== "") ? `<div class="line">${drawn.map(([, html]) => html).join("")}${alone}</div>` : "";
}).join("");

function lead({ name }, index, head, workers, folded) {
  const label = esc(say().fold(head.title, folded));
  const picture = face({ id: head.id, status: poseOf(head.status, workers.some((one) => one.status === "working")), look: figures.looks[name], name, title: head.title, index, settings: figures, size: rows.lead.density === "compact" ? 22 : 28, esc });
  const fold = workers.length > 0 ? `<button class="fold" data-toggle="folded:${esc(name)}" aria-expanded="${!folded}" aria-label="${label}" title="${label}">${workers.length}<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg></button>` : "";
  return `<div class="lead ${rows.lead.density}${LINES.filter((line) => rows.lead[line].length > 0).length === 1 ? " single" : ""}" data-bot-area>${picture}<div class="lines">${lines(rows.lead, head, workers, false, fold)}</div></div>`;
}
const worker = (thread) => `<div class="worker ${rows.worker.density}"><div class="lines">${lines(rows.worker, thread, [], true)}</div></div>`;

export default {
  get controls() {
    const { show, all, teams, mine, sort, t3, own: mineToo, newest, name } = say();
    return [{ id: "show", label: show, options: { all, teams, mine } }, { id: "sort", label: sort, marks: false, options: { t3, own: mineToo, newest, name } }];
  },
  list(threads, view) {
    const leading = new Set(teams.map((team) => team.lead)), isLeft = (thread) => thread.section === "settled" || thread.section === "snoozed";
    // A superagent stands in its place also when somebody settled it, on the phone or from outside.
    const open = threads.filter((thread) => leading.has(thread.threadId) || !isLeft(thread)), byId = new Map(open.map((thread) => [thread.threadId, thread]));
    const sorted = (list) =>
      view.sort === "newest" ? list.toSorted((a, b) => (b.askedAt ?? b.createdAt).localeCompare(a.askedAt ?? a.createdAt))
      : view.sort === "name" ? list.toSorted((a, b) => a.title.localeCompare(b.title, t3.language, { numeric: true }))
      : list;
    const wanted = (thread) => view.show !== "mine" || isMine(thread);
    const taken = new Set(), answer = [], visible = [];
    const leads = teams.map((team, index) => ({ team, index, head: byId.get(team.lead) })).filter(({ head }) => head), isLead = new Set(leads.map(({ head }) => head.id));
    // As T3 Code has the threads, not as the folders are called.
    const heads = sorted(inPlace(open.filter((thread) => isLead.has(thread.id)))), listed = leads.toSorted((a, b) => heads.indexOf(a.head) - heads.indexOf(b.head));
    if (view.sort === "own") { const names = inMyOrder(listed.map(({ team }) => team.name)); listed.sort((a, b) => names.indexOf(a.team.name) - names.indexOf(b.team.name)); }
    standing = listed.map(({ team, head }) => ({ name: team.name, id: head.id }));
    for (const { team, index, head } of listed) {
      if (taken.has(head.id)) continue;
      const mine = new Set(team.workers), workers = open.filter((thread) => mine.has(thread.threadId) && !taken.has(thread.id) && !isLead.has(thread.id)), folded = Boolean(view[`folded:${team.name}`]);
      for (const thread of [head, ...workers]) taken.add(thread.id);
      // Said before it works: T3 Code uses the last answer until the next one, and would show the row down there for a moment and scroll after it.
      const hidden = !wanted(head) && !workers.some(wanted);
      answer.push({ id: head.id, ...(head.section === "pinned" ? {} : { section: "active" }), hidden, html: lead(team, index, head, workers, folded), movable: true, stays: true, menu: [{ id: "superagent", label: say().customize, opens: "settings" }] });
      if (!hidden) visible.push({ id: head.id, pinned: head.section === "pinned" });
      // Folded, none is shown: the superagent's own row says how many wait or failed.
      for (const thread of sorted(workers)) answer.push({ id: thread.id, under: head.id, hidden: !wanted(thread) || folded, html: worker(thread), menu: [{ id: "worker", label: say().customize, opens: "settings" }] });
    }
    for (const thread of sorted(open.filter((one) => !taken.has(one.id)))) answer.push({ id: thread.id, hidden: view.show === "teams" || !wanted(thread) });
    // As the list draws them: pinned superagents first, then the rest, each in the order above.
    jumps = [...visible.filter((one) => one.pinned), ...visible.filter((one) => !one.pinned)].map((one) => one.id).slice(0, 9);
    wake(figures);
    return answer;
  },
  /** Where Cmd+1..9 (or whatever T3 Code binds for thread.jump.1..9) should lead. */
  jumps() { return jumps; },
  /** From whatever order they stood in, the user's own is made of it, and chosen. */
  onMove({ id, before, after }) {
    const nameOf = (one) => standing.find((head) => head.id === one)?.name, name = nameOf(id), now = standing.map((head) => head.name);
    if (!name) return;
    // Those without an open thread keep their place in it, behind whom they stood.
    const next = now.filter((one) => one !== name);
    for (const [at, one] of order.entries()) if (!now.includes(one)) next.splice(next.indexOf(order.slice(0, at).findLast((other) => next.includes(other))) + 1, 0, one);
    next.splice(before ? next.indexOf(nameOf(before)) : next.indexOf(nameOf(after)) + 1, 0, name);
    const old = order;
    order = next;
    // What isn't saved goes back, so nobody takes it for done.
    own.save(next, () => t3.call("order", next)).catch(() => { if (order === next) { order = old; t3.refresh(); } });
    return { sort: "own" };
  },
};
t3.on("order", (next) => { if (own.isOld(next)) return; order = next; t3.refresh(); });
// Before the teams, so nobody is drawn with somebody else's figure first.
t3.on("figures", (next) => { figures = cleanFigures(next); t3.refresh(); });
t3.on("teams", (next) => { teams = next; t3.refresh(); });
t3.on("rows", (next) => { rows = clean(next); t3.refresh(); });
