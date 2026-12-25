// The page for the phone. Who may walk where is in ground.js; here they are drawn, move, and answer a press.
import { bot } from "./bots.js";
import { cleanFigures } from "./figures.js";
import { measure, spot, tidy, Yard } from "./ground.js";
import { poseOf } from "./face.js";
import { projectIcon } from "./project-icon.js";
import { say } from "./words.js";

const yard = document.querySelector("#yard"), sheet = document.querySelector("#sheet"), calm = matchMedia("(prefers-reduced-motion: reduce)");
const COLORS = ["#7c5cff", "#0d9488", "#d9622b", "#c9418a", "#2f7de1", "#8a7a1f"], SPEED = { hurry: 95, work: 70, stroll: 34 }, REACH = 28, FIRST = 3;
let crew = null, asked = {}, figures = cleanFigures(null), order = [], setupState = null;
let people = [], ground = null, places = null, opened = null, isAll = false, isLoaded = false, copiedTimer = 0;
/** What is on the page for each superagent, by its name. */
const ones = new Map();

const el = (tag, name = "", text) => { const element = document.createElement(tag); if (name) element.className = name; if (text !== undefined) element.textContent = text; return element; };
const set = (element, text) => { if (element.textContent !== text) element.textContent = text; };

/** How a superagent stands: what it does, whether it needs the user, and that in one short line. */
const decisionsEnabled = () => (setupState ? Boolean(setupState.decisionsActive) : true);
function person({ name, lead, workers }, index) {
  const words = say().yard, decisions = decisionsEnabled() ? (asked[name] ?? []) : [], count = (status) => workers.filter((one) => one.status === status).length;
  const waits = decisions.length > 0 || lead.status === "waiting-for-you" || count("waiting-for-you") > 0;
  const pose = lead.status === "failed" ? "failed" : waits ? "waiting-for-you" : poseOf(lead.status, count("working") > 0);
  const ofWorkers = (status) => (count(status) > 0 ? words.workersAre[status](count(status)) : null);
  const line = lead.status === "failed" ? words.states.failed : lead.status === "waiting-for-you" ? words.states["waiting-for-you"] : decisions.length > 0 ? words.decisions(decisions.length)
    : ofWorkers("waiting-for-you") ?? ofWorkers("failed") ?? (lead.status === "working" ? words.states.working : (ofWorkers("working") ?? words.states.idle));
  return { id: name, name, index, title: lead.title, lead, workers, decisions, waits: waits && lead.status !== "failed", pose, line, tone: pose === "failed" || (pose !== "waiting-for-you" && count("failed") > 0) ? "broken" : pose === "waiting-for-you" ? "needs" : "" };
}
/** The user's own order from the thread list; whoever is new comes last. */
const inOrder = (list) => list.toSorted((a, b) => (order.indexOf(a.name) + 1 || 1e6) - (order.indexOf(b.name) + 1 || 1e6));

const picture = ({ name, title, index }, status, size, moves) => (figures.figures
  ? bot(figures.looks[name] ?? name, status, { size, settings: { activity: moves ? "always" : "off", hover: false, change: false } })
  : `<b class="face" style="background:${COLORS[index % COLORS.length]}"></b>`);
/** Draws the figure anew only when it does something else. */
function pose(one, status, moves) {
  const { person } = one, from = JSON.stringify([figures.looks[person.name], figures.figures, status, moves, ground.size]);
  if (one.drawn === from) return;
  one.drawn = from;
  one.turn.innerHTML = picture(person, status, ground.size, moves);
  const face = one.turn.querySelector(".face");
  if (face) face.textContent = [...person.title.trim()][0]?.toUpperCase() ?? "?";
}
const isStill = () => calm.matches || figures.activity === "off" || Boolean(ground?.isFull);
const isPaused = () => document.hidden || sheet.open || isStill();

/** One superagent does the next thing, and says when it does another. */
const later = (one, ms) => { clearTimeout(one.timer); if (!isPaused()) one.timer = setTimeout(act, ms, one); };
const between = (least, most) => least + Math.random() * (most - least);
/** For a moment it does on its spot what it does: waves, runs, looks around. */
function move(one, ms) {
  pose(one, one.person.pose, true);
  clearTimeout(one.rest);
  one.rest = setTimeout(() => { if (!one.walk) pose(one, one.person.pose, false); }, ms);
}
function act(one) {
  if (isPaused() || one.walk || one.isHeld) return;
  const { person } = one;
  if (person.pose === "failed") { if (Math.random() < .4) move(one, 1500); return later(one, between(6000, 12000)); }
  const { step, ask, askStep } = places.plan(person.id), isIdle = person.pose === "idle";
  // Whoever stands in the way of one that waits goes first.
  if (ask && !ones.get(ask).isHeld) walk(ones.get(ask), askStep, "work");
  if (step && (person.waits || person.pose === "working" || Math.random() < (isIdle ? .5 : .4))) return walk(one, step, person.waits ? "hurry" : person.pose === "working" ? "work" : "stroll");
  if (!step && person.pose === "working") {
    const other = places.neighbour(person.id, (id) => { const { isHeld, walk, person } = ones.get(id); return !isHeld && !walk && person.pose !== "failed"; });
    if (other) walk(ones.get(other.id), other.step, "stroll");
  }
  if (!isIdle) move(one, person.pose === "watching" ? 2400 : 1800);
  later(one, ask ? 1500 : person.waits ? between(4500, 8000) : person.pose === "working" ? between(2200, 4000) : isIdle ? between(9000, 22000) : between(5000, 9000));
}
const put = (one, at) => { one.at = at; one.button.style.transform = `translate(${at.x}px, ${at.y}px)`; };
function walk(one, step, pace) {
  const from = one.at, to = spot(ground, step.cell, Math.random), far = Math.hypot(to.x - from.x, to.y - from.y);
  places.go(one.person.id, step);
  clearTimeout(one.rest);
  one.button.classList.toggle("left", to.x < from.x - 4);
  one.button.classList.toggle("stroll", pace === "stroll");
  pose(one, "working", true);
  put(one, to);
  // The browser moves it by itself, without this page doing anything for each picture.
  const walk = one.walk = one.button.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform: `translate(${to.x}px, ${to.y}px)` }], { duration: far / SPEED[pace] * 1000 });
  walk.onfinish = () => {
    if (one.walk !== walk) return;
    one.walk = null;
    places.arrived(one.person.id);
    one.button.classList.remove("left", "stroll");
    pose(one, one.person.pose, false);
    hurry();
    // At work it goes on soon; who hurries to the front goes on at once.
    later(one, one.person.waits ? 0 : one.person.pose === "working" ? between(200, 2500) : between(6000, 16000));
  };
}
/** Whoever waits and isn't at the front yet tries again. */
function hurry() { for (const one of ones.values()) if (!one.walk && one.person.waits && !places.isFront(places.all.get(one.person.id).cell)) later(one, 0); }
function halt(one) { one.walk?.cancel(); one.walk = null; clearTimeout(one.timer); clearTimeout(one.rest); one.button.classList.remove("left", "stroll"); }
/** Everybody goes on, each at a moment of its own; or all stand still. */
function run() {
  yard.toggleAttribute("data-paused", isPaused());
  for (const one of ones.values()) {
    clearTimeout(one.timer);
    if (isPaused()) { clearTimeout(one.rest); one.walk?.pause(); if (!one.walk) pose(one, one.person.pose, false); }
    else if (one.walk) { if (!one.isHeld) one.walk.play(); }
    else later(one, one.person.waits && !places.isFront(places.all.get(one.person.id).cell) ? 0 : between(300, 5000));
  }
}

const ruler = document.createElement("canvas").getContext("2d");
/** How many lines the longest name needs in this width, two at most. */
const linesOf = (width) => { ruler.font = `500 16px ${getComputedStyle(document.body).fontFamily}`; return people.some(({ title }) => ruler.measureText(title).width > width - 4) ? 2 : 1; };

function element(person) {
  const button = el("button", "one"), body = el("span", "body"), turn = el("span", "turn"), count = el("b", "count"), title = el("strong"), line = el("small");
  body.append(turn, count);
  button.append(body, title, line);
  button.type = "button";
  const one = { person, button, turn, count, title, line, at: null, walk: null, isHeld: false };
  button.onclick = (event) => { event.stopPropagation(); byKeys = event.detail === 0; press(one); };
  return one;
}
function drawOne(one) {
  const { person } = one, { title, line, tone, decisions } = person, words = say().yard;
  set(one.title, title); set(one.line, line); set(one.count, decisions.length > 99 ? "99+" : String(decisions.length));
  one.count.hidden = decisions.length === 0;
  one.line.className = tone;
  one.button.dataset.pose = person.pose;
  one.button.dataset.of = person.name;
  one.button.setAttribute("aria-label", [title, line, decisions.length > 0 && line !== words.decisions(decisions.length) && words.decisions(decisions.length)].filter(Boolean).join(", "));
}
/** After news: who is there, and how they stand. `isNew`: the window has another size, so everybody gets a place anew. */
async function copyText(text, button) {
  const words = say().setup;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fallback below */ }
  if (!ok) {
    const area = el("textarea", "", text);
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
  }
  if (ok && button) {
    button.textContent = words.copied;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { button.textContent = words.copy; }, 1800);
  }
}
function renderSetup() {
  const words = say().setup, box = el("section", "setup"), card = el("div", "card setup-card"), prompt = el("textarea", "setup-prompt"), actions = el("div", "setup-actions"), copy = el("button", "primary", words.copy), waiting = el("p", "setup-waiting", words.waiting);
  prompt.id = "onboarding-prompt";
  prompt.readOnly = true;
  prompt.rows = 5;
  prompt.value = words.prompt;
  prompt.setAttribute("aria-label", words.promptLabel);
  copy.type = "button";
  copy.onclick = () => void copyText(words.prompt, copy);
  actions.append(copy, el("span", "setup-hint", setupState?.rawHome ? words.statusMissing(setupState.rawHome) : ""));
  card.append(el("h1", "", words.title), el("p", "setup-subtitle", words.subtitle), prompt, actions, waiting);
  box.append(card);
  ground = places = null;
  yard.className = "setup-mode";
  yard.replaceChildren(box);
  drawSheet();
}
function draw(isNew = false) {
  document.documentElement.lang = say().locale;
  if (setupState?.needsSetup) { isLoaded = true; return renderSetup(); }
  if (crew === null) return;
  isLoaded = true;
  const before = ground;
  people = inOrder(crew.map(person));
  for (const [name, one] of ones) if (!people.some((person) => person.name === name)) { halt(one); one.button.remove(); ones.delete(name); }
  if (people.length === 0) { ground = places = null; yard.className = ""; yard.replaceChildren(nothing()); return drawSheet(); }
  yard.querySelector(".empty, .wait")?.remove();
  ground = measure(yard.clientWidth, yard.clientHeight, people.length, linesOf);
  const isOther = isNew || JSON.stringify(before) !== JSON.stringify(ground);
  if (isOther) {
    for (const one of ones.values()) halt(one);
    places = new Yard(ground);
    yard.className = [ground.isAside && "aside", ground.isFull && "full"].filter(Boolean).join(" ");
    for (const [name, value] of Object.entries({ size: ground.size, width: ground.width, height: ground.height, total: ground.total })) yard.style.setProperty(`--${name}`, `${value}px`);
    yard.style.setProperty("--lines", ground.lines);
  }
  const came = [];
  for (const [index, person] of people.entries()) {
    let one = ones.get(person.name);
    if (!one) { ones.set(person.name, (one = element(person))); came.push(one); }
    const had = one.person;
    one.person = person;
    drawOne(one);
    // In their order for the keys and for screen readers, wherever they walk.
    if (yard.children[index] !== one.button) yard.insertBefore(one.button, yard.children[index] ?? null);
    if (had.pose !== person.pose && !isOther && !one.walk) { pose(one, person.pose, false); if (!isStill()) later(one, 0); }
  }
  if (isOther || came.length > 0) places.settle(people); else for (const person of people) places.all.get(person.id).waits = person.waits;
  const row = isStill() ? tidy(ground, people.length) : null;
  for (const [index, person] of people.entries()) {
    const one = ones.get(person.name);
    if (row) { halt(one); put(one, row[index]); }
    else if (isOther || one.at === null) put(one, spot(ground, places.all.get(person.id).cell, Math.random));
    if (!one.walk) pose(one, person.pose, false);
  }
  if (isOther || came.length > 0) run();
  // Somebody waits now who didn't, or no longer: the front changes for all.
  else hurry();
  drawSheet();
}
function nothing() { const box = el("div", "empty"); box.append(el("i", "icon-bot"), el("h2", "", say().yard.none), el("p", "", say().yard.noneHint)); return box; }

// A finger on one, or close beside it: it stands still until the finger is gone.
const nearest = (x, y) => {
  let best = null, least = REACH;
  for (const one of ones.values()) { const box = one.button.getBoundingClientRect(), far = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom)); if (far < least) { least = far; best = one; } }
  return best;
};
let held = null;
const release = () => { const one = held; held = null; if (!one) return; one.isHeld = false; one.button.classList.remove("held"); if (one.walk) { if (!isPaused()) one.walk.play(); } else later(one, 1500); };
yard.addEventListener("pointerdown", (event) => { release(); const one = event.isPrimary ? nearest(event.clientX, event.clientY) : null; if (!one) return; held = one; one.isHeld = true; one.walk?.pause(); one.button.classList.add("held"); });
// After the press itself, which comes last.
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => setTimeout(release, type === "pointerup" ? 60 : 0));
yard.addEventListener("click", ({ clientX, clientY }) => { const one = nearest(clientX, clientY); if (one) { byKeys = false; press(one); } });
addEventListener("contextmenu", (event) => event.preventDefault());

let notice = 0;
function tell(text) {
  document.querySelector("#notice")?.remove();
  const box = el("p", "notice error"); box.id = "notice"; box.setAttribute("role", "alert"); box.append(el("i", "icon-circle-alert"), el("span", "", text));
  (sheet.open ? sheet : document.body).append(box);
  clearTimeout(notice); notice = setTimeout(() => box.remove(), 6000);
}
async function openThread({ environmentId, threadId }) {
  // Before the chat opens, so that "back" leads from there to this page and not to a step nobody sees.
  if (sheet.open) await shut();
  try { await t3.threads.open({ environmentId, threadId }); } catch { tell(say().yard.failed); }
}
/** The decisions of one superagent, in the mod for them. Where that is off, its line above the writing box or the words in the chat are the way. */
async function openDecisions(lead, entry) {
  if (sheet.open) await shut();
  try { await t3.open("page", { mod: "decisions", thread: { environmentId: lead.environmentId, threadId: lead.threadId }, entry }); } catch { await openThread(lead); }
}
/** What opens is the same for everyone: the chat first and largest, under it what waits and who works. */
function press(one) {
  const { person } = one;
  opened = person.name; isAll = false;
  drawSheet();
  sheet.showModal();
  // A ring stands only where the keys are used.
  if (!byKeys) sheet.focus({ preventScroll: true });
  sheet.scrollTop = 0;
  // The way back on a phone closes it.
  history.pushState({ sheet: true }, "");
  run();
}
/** Closes it, and takes its step in the history away again. */
let leaving = null;
function shut() {
  if (!sheet.open) return Promise.resolve();
  sheet.close();
  if (history.state?.sheet !== true) return Promise.resolve();
  return new Promise((done) => { leaving = done; setTimeout(done, 400); history.back(); });
}
addEventListener("popstate", () => { leaving?.(); leaving = null; if (sheet.open && history.state?.sheet !== true) sheet.close(); });
sheet.addEventListener("cancel", (event) => { event.preventDefault(); void shut(); });
sheet.addEventListener("close", () => { if (byKeys) ones.get(opened)?.button.focus({ preventScroll: true }); else document.activeElement?.blur(); opened = null; run(); });
sheet.addEventListener("click", (event) => { if (event.target === sheet && event.clientY < sheet.getBoundingClientRect().top) void shut(); });

const logos = new Map();
function logo(thread) {
  const box = el("span", `logo ${thread.status}`), key = thread.project ?? "";
  box.setAttribute("aria-hidden", "true");
  box.append(projectIcon(thread, () => { if (!logos.has(key)) logos.set(key, t3.call("logo", { threadId: thread.threadId }).catch(() => { logos.delete(key); return null; })); return logos.get(key); }));
  return box;
}
function row(before, text, more, tone, open) {
  const item = el("li"), button = el("button", "row"), about = el("span"), next = el("i", "icon-chevron-right");
  about.append(el("b", "", text));
  if (more) about.append(el("small", tone, more));
  button.append(before, about, next);
  button.onclick = () => void open();
  item.append(button);
  return item;
}
let sheetFrom = "", byKeys = false;
function drawSheet() {
  if (opened === null) return;
  const person = people.find((one) => one.name === opened), words = say().yard;
  if (!person) return void shut();
  const from = JSON.stringify([person, isAll, say().locale, figures]);
  if (from === sheetFrom && sheet.childElementCount > 0) return;
  sheetFrom = from;
  // What had the keys has them again after it is drawn anew.
  const at = [...sheet.querySelectorAll("button")].indexOf(document.activeElement);
  const { decisions, workers, lead } = person, header = el("header"), figure = el("span"), about = el("div"), close = el("button", "ghost square"), open = el("button", "primary open", words.open);
  figure.innerHTML = picture(person, person.pose, 44, false);
  if (figure.querySelector(".face")) figure.replaceChildren();
  about.append(el("h1", "", person.title), el("small", "", words.states[lead.status]));
  close.append(el("i", "icon-x")); close.setAttribute("aria-label", words.close); close.onclick = () => void shut();
  header.append(figure, about, close);
  open.prepend(el("i", "icon-message-square"));
  open.onclick = () => void openThread(lead);
  const parts = [header, open], section = (title, rows) => { const list = el("ul", "rows"); list.append(...rows); parts.push(el("h2", "", title), list); };
  if (decisions.length > 0) {
    section(`${words.decisionsTitle} ${decisions.length}`, (isAll || decisions.length === FIRST + 1 ? decisions : decisions.slice(0, FIRST)).map((one) => row(el("i", "icon-inbox"), one.question, one.urgent ? words.urgent : null, "needs", () => openDecisions(lead, one.id))));
    if (!isAll && decisions.length > FIRST + 1) { const more = el("button", "ghost more", words.all(decisions.length)); more.onclick = () => { isAll = true; drawSheet(); }; parts.push(more); }
  }
  const TONES = { working: "busy", "waiting-for-you": "needs", failed: "broken", idle: "" };
  if (workers.length > 0) section(`${words.workersTitle} ${workers.length}`, workers.map((one) => row(logo(one), one.title, [words.states[one.status], one.project].filter(Boolean).join(" · "), TONES[one.status], () => openThread(one))));
  sheet.setAttribute("aria-label", person.title);
  sheet.replaceChildren(...parts);
  if (at >= 0) sheet.querySelectorAll("button")[at]?.focus({ preventScroll: true });
}

document.addEventListener("visibilitychange", run);
calm.addEventListener("change", () => draw(true));
new ResizeObserver(() => draw()).observe(yard);
t3.on("setup", (next) => { setupState = next; draw(true); });
t3.on("figures", (next) => { const wasStill = isStill(); figures = cleanFigures(next); draw(wasStill !== isStill()); });
t3.on("order", (next) => { order = next; draw(); });
t3.on("asked", (next) => { asked = next; draw(); });
t3.on("crew", (next) => { crew = next; draw(); });
t3.onContext(() => draw());
// The list of the threads comes from T3 Code's window, which has just opened.
setTimeout(() => { if (!isLoaded) { const box = el("p", "wait empty", say().yard.loading); box.setAttribute("role", "status"); yard.append(box); } }, 1500);
