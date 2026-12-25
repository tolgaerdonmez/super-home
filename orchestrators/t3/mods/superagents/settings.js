// How the rows look: lines of items to drag, as in T3 Code's own "Sidebar thread rows". Every change is saved at once, and the list follows.
import { drawFigures, showFigure } from "./settings-figures.js";
import { clean, DEFAULTS, DENSITIES, hiddenOf, ITEMS, LINES, move, parse } from "./layout.js";
import { echoes } from "./echoes.js";
import { icon } from "./icons.js";
import { saveProblem, say } from "./words.js";

let rows = null, kind = "lead", problem = "", drag = null, setupState = null, setupPicked = false, savedNote = "", copiedTimer = 0;
const el = (tag, className = "", text = "", more = {}) => Object.assign(document.createElement(tag), { className, textContent: text }, more);
const said = el("div", "said");
said.setAttribute("aria-live", "polite");
const LANES = [...LINES, "hidden"], tokensOf = (line) => (line === "hidden" ? hiddenOf(kind, rows[kind]) : rows[kind][line]);
const own = echoes();
const isStart = () => JSON.stringify(rows[kind]) === JSON.stringify(clean(DEFAULTS)[kind]);

async function save(row) {
  rows = clean({ ...rows, [kind]: row });
  draw();
  const now = rows;
  try { await own.save(now, () => t3.call("rows", now)); problem = ""; } catch (error) { problem = saveProblem(error); }
  draw();
}
/** `focus`: the item that was moved keeps the keyboard. */
function put(from, line, at) {
  const { id } = parse(from.token), next = move(rows[kind], from, line, at, kind);
  if (next === rows[kind]) return;
  void save(next);
  said.textContent = say().moved(say().items[id], say().lines[line]);
  const spot = line === from.line && at > from.at ? at - 1 : at, lane = document.querySelector(`[data-line="${line}"] .items`);
  (id === "space" ? lane?.children[Math.min(spot, lane.children.length - 1)]?.querySelector("button") : document.querySelector(`[data-item="${id}"] > button`))?.focus({ preventScroll: true });
}

function chip(token, line, at) {
  const { id, look } = parse(token), name = say().items[id], box = el("span", `chip${id === "space" ? " space" : ""}`), grip = el("button", "", "", { type: "button" }), from = { line, at, token };
  box.dataset.item = id;
  const face = () => (id === "space" ? [name] : [icon("grip"), icon(id), el("span", "", name)]);
  grip.append(...face());
  box.append(grip);
  grip.onpointerdown = (event) => {
    if (event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY };
    grip.setPointerCapture(event.pointerId);
    grip.onpointermove = (now) => {
      if (!drag && Math.hypot(now.clientX - start.x, now.clientY - start.y) < 4) return;
      if (!drag) { drag = { from, ghost: el("span", "chip flying"), mark: el("span", "mark"), target: null }; drag.ghost.append(...face()); document.body.append(drag.ghost); box.classList.add("dragged"); }
      Object.assign(drag.ghost.style, { left: `${now.clientX + 6}px`, top: `${now.clientY - 14}px` });
      aim(now.clientX, now.clientY);
    };
    const end = (drop) => () => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      const done = drag;
      if (!done) return;
      stop();
      if (drop && done.target) put(from, done.target.line, done.target.at); else draw();
    };
    grip.onpointerup = end(true);
    grip.onpointercancel = end(false);
  };
  grip.onkeydown = (event) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (!step) return;
    event.preventDefault();
    const to = LANES[LANES.indexOf(line) + step[0]];
    if (step[0] !== 0) return to && put(from, to, Math.min(at, tokensOf(to).length));
    const count = tokensOf(line).length;
    if (line !== "hidden" && at + step[1] >= 0 && at + step[1] < count) put(from, line, step[1] > 0 ? at + 2 : at - 1);
  };
  if (ITEMS[id].length > 0 && line !== "hidden") {
    const choice = el("select", "ghost tiny");
    choice.setAttribute("aria-label", say().lookOf(name));
    choice.append(...ITEMS[id].map((one) => new Option(say().looks[one], one, false, one === look)));
    choice.onchange = () => { void save({ ...rows[kind], [line]: rows[kind][line].map((other, n) => (n === at ? `${id}:${choice.value}` : other)) }); document.querySelector(`[data-item="${id}"] select`)?.focus(); };
    box.append(choice);
  }
  return box;
}
/** Shows where the item would land. Nothing else moves while dragging, so the place under the pointer stays. */
function aim(x, y) {
  drag.mark.remove();
  for (const lane of document.querySelectorAll(".lane")) lane.classList.remove("target");
  const lane = [...document.querySelectorAll(".lane")].find((one) => { const box = one.getBoundingClientRect(); return y >= box.top - 3 && y < box.bottom + 3 && x >= box.left && x <= box.right; });
  drag.target = null;
  if (!lane || (lane.dataset.line === "hidden" && parse(drag.from.token).id === "title")) return;
  lane.classList.add("target");
  const items = lane.querySelector(".items"), chips = [...items.children];
  const next = chips.findIndex((one) => { const box = one.getBoundingClientRect(); return y < box.bottom + 2 && (y < box.top - 2 || x < box.left + box.width / 2); }), at = next < 0 ? chips.length : next;
  drag.target = { line: lane.dataset.line, at };
  if (lane.dataset.line !== "hidden") items.insertBefore(drag.mark, chips[at] ?? null);
}
function stop() { drag?.ghost.remove(); drag?.mark.remove(); drag = null; }

async function copyPrompt(button) {
  const words = say().setup;
  let ok = false;
  try { await navigator.clipboard.writeText(words.prompt); ok = true; } catch { /* fallback below */ }
  if (!ok) {
    const area = el("textarea", "", words.prompt);
    area.value = words.prompt;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
  }
  if (ok) {
    button.textContent = words.copied;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { button.textContent = words.copy; }, 1800);
  }
}
function drawSetup() {
  const words = say().setup, wrap = el("div", "setup-pane");
  const status = el("p", `notice ${setupState?.needsSetup ? "warning" : ""}`, setupState?.needsSetup ? words.statusMissing(setupState.rawHome) : words.statusReady(setupState.home));
  const field = el("label", "field-row");
  field.append(el("span", "", words.homeLabel));
  const row = el("div", "home-row"), input = el("input", "", "", { type: "text", id: "superagents-home-path", placeholder: words.homePlaceholder, value: setupState?.rawHome ?? "" });
  const saveBtn = el("button", "primary tiny", words.save, {
    type: "button",
    onclick: async () => {
      try {
        setupState = await t3.call("config", { home: input.value });
        problem = "";
        savedNote = words.saved;
      } catch (error) {
        problem = saveProblem(error);
        savedNote = "";
      }
      draw();
    },
  });
  row.append(input, saveBtn);
  field.append(row);
  if (!setupState?.needsSetup) field.append(el("small", "hint-inline", setupState.hasMarker ? words.markerFound : words.markerMissing));

  const decBox = el("div", "setting"), decRight = el("div", "segmented");
  decRight.setAttribute("role", "group");
  decRight.setAttribute("aria-label", words.decisionsLabel);
  const currentMode = setupState?.decisionsMode ?? "auto";
  for (const [val, key] of [["auto", "auto"], [true, "on"], [false, "off"]]) {
    const b = el("button", "", words.decisionsModes[key], {
      type: "button",
      onclick: async () => {
        try { setupState = await t3.call("config", { decisions: val }); problem = ""; savedNote = words.saved; }
        catch (error) { problem = saveProblem(error); savedNote = ""; }
        draw();
      },
    });
    b.setAttribute("aria-pressed", String(currentMode === val));
    decRight.append(b);
  }
  decBox.append(el("span", "", words.decisionsLabel), decRight);

  const parentRow = el("label", "setting toggle-row"), parentCheck = el("input", "", "", {
    type: "checkbox",
    id: "superagents-parent-fallback",
    checked: setupState?.autoGroupByParent !== false,
    onchange: async () => {
      try { setupState = await t3.call("config", { autoGroupByParent: parentCheck.checked }); problem = ""; savedNote = words.saved; }
      catch (error) { problem = saveProblem(error); savedNote = ""; }
      draw();
    },
  });
  parentRow.append(el("span", "", words.parentLabel), parentCheck);

  const promptLabel = el("h3", "", words.promptLabel), prompt = el("textarea", "setup-prompt", "", { id: "settings-onboarding-prompt", readOnly: true, rows: 4, value: words.prompt });
  const copyBtn = el("button", "ghost tiny", words.copy, { type: "button", onclick: () => void copyPrompt(copyBtn) });

  wrap.append(
    status,
    field,
    decBox,
    el("p", "hint tight", `${words.decisionsHint} (${words.decisionsState(Boolean(setupState?.decisionsActive))})`),
    parentRow,
    el("p", "hint tight", words.parentHint),
    promptLabel,
    prompt,
    copyBtn,
  );
  if (savedNote && !problem) wrap.append(el("p", "hint tight", savedNote));
  if (problem) { const t = el("p", "notice error", problem); t.setAttribute("role", "alert"); wrap.append(t); }
  return [wrap];
}
function draw() {
  if (!rows || drag) return;
  document.documentElement.lang = say().locale;
  // Everything is drawn anew; what had the keyboard keeps it.
  const at = [...document.querySelectorAll("button, select, input")].indexOf(document.activeElement);
  const tabDefs = [["lead", say().leads], ["worker", say().workerRows], ["figures", say().figures], ...(setupState ? [["setup", say().setupTab]] : [])];
  const tabs = el("div", "segmented wide");
  tabs.setAttribute("role", "tablist");
  tabs.append(...tabDefs.map(([name, label]) => {
    const tab = el("button", "", label, { type: "button", onclick: () => { kind = name; draw(); document.querySelector('[aria-selected="true"]').focus(); } });
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(name === kind));
    return tab;
  }));
  if (kind === "setup" && setupState) {
    document.body.replaceChildren(tabs, ...drawSetup(), said);
    return void restore(at);
  }
  if (kind === "figures") {
    document.body.replaceChildren(tabs, ...drawFigures(draw, said), said);
    return void restore(at);
  }
  const row = rows[kind], lanes = LANES.map((line) => {
    const lane = el("div", `lane ${line}`), items = el("div", "items");
    lane.dataset.line = line;
    lane.setAttribute("role", "group");
    lane.setAttribute("aria-label", say().lines[line]);
    items.dataset.empty = say().empty;
    items.append(...tokensOf(line).map((token, at) => chip(line === "hidden" && ITEMS[token].length > 0 ? `${token}:${ITEMS[token][0]}` : token, line, at)));
    lane.append(el("span", "", say().lines[line]), items);
    return lane;
  });
  const density = el("div", "segmented"), foot = el("div", "foot"), more = el("div", "foot");
  density.setAttribute("role", "group");
  density.setAttribute("aria-label", say().density);
  density.append(...DENSITIES.map((name) => { const one = el("button", "", say().densities[name], { type: "button", onclick: () => { void save({ ...rows[kind], density: name }); document.querySelector(`[aria-label="${say().density}"] [aria-pressed="true"]`)?.focus(); } }); one.setAttribute("aria-pressed", String(name === row.density)); return one; }));
  foot.append(el("span", "", say().density), density);
  const add = el("button", "ghost tiny", "", { type: "button", onclick: () => void save({ ...rows[kind], bottom: [...rows[kind].bottom, "space"] }) });
  add.append(icon("plus"), say().addSpace);
  more.append(add, el("span"),
    el("button", "ghost tiny", say().reset, { type: "button", disabled: isStart(), onclick: () => void save(DEFAULTS[kind]) }));
  const trouble = el("p", "notice error", problem);
  trouble.setAttribute("role", "alert");
  document.body.replaceChildren(tabs, el("p", "hint", say().hint), ...lanes, foot, more, ...(problem ? [trouble] : []), said);
  restore(at);
}
const restore = (at) => { if (at >= 0) document.querySelectorAll("button, select, input")[at]?.focus({ preventScroll: true }); };
t3.on("setup", (next) => {
  setupState = next;
  if (!setupPicked && next?.needsSetup) { kind = "setup"; setupPicked = true; }
  draw();
});
t3.on("rows", (next) => { const told = clean(next), from = JSON.stringify(rows); if (own.isOld(told)) return; rows = told; if (JSON.stringify(rows) !== from) draw(); });
t3.onContext(draw);
// From the menu of a row: to what is about that row.
t3.onOpen(({ thread, entry }) => {
  if (entry === "worker") kind = "worker";
  if (entry === "superagent") kind = "figures";
  draw();
  if (entry === "superagent") showFigure(thread.threadId);
});
addEventListener("keydown", (event) => { if (event.key === "Escape" && drag) { event.preventDefault(); stop(); draw(); } });

// Escape on an open list closes the list only, the settings stay.
addEventListener("keydown", (event) => { if (event.key === "Escape" && document.querySelector("select:open")) event.stopImmediatePropagation(); }, true);
