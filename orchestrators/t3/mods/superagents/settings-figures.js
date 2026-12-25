// The tab "Figures": when they move, and which one each superagent has. Every change is saved at once; the list and the chat follow.
import { bot, COLORS, MARKS } from "./bots.js";
import { echoes } from "./echoes.js";
import { ACTIVITIES, cleanFigures } from "./figures.js";
import { icon } from "./icons.js";
import { saveProblem, say } from "./words.js";

const el = (tag, className = "", text = "", more = {}) => Object.assign(document.createElement(tag), { className, textContent: text }, more);
const still = matchMedia("(prefers-reduced-motion: reduce)");
let figures = null, teams = [], titles = new Map(), opened = "", wanted = null, problem = "", redraw = () => {}, saving = Promise.resolve();
const own = echoes();

/** A figure as it stands in the list when it waits: upright and awake, so its sign is easy to see. */
const figure = (look, size) => { const box = el("span", "figure"); box.innerHTML = bot(look, "waiting-for-you", { size, settings: { activity: "off", hover: figures.hover } }); return box; };
function save(change) {
  figures = cleanFigures({ ...figures, ...change, looks: { ...figures.looks, ...change.looks } });
  redraw();
  // One after the other, so a quick second press can't be overtaken by the first.
  const before = saving;
  saving = own.save(figures, () => before.then(() => t3.call("figures", change))).then(() => { problem = ""; }, (error) => { problem = saveProblem(error); }).then(() => redraw());
}
function line(label, control) { const row = el("div", "setting"); row.append(el("span", "", label), control); return row; }
function toggle(name) {
  const button = el("input", "switch", "", { type: "checkbox", checked: figures[name], disabled: name !== "figures" && !figures.figures, onchange: () => save({ [name]: button.checked }) });
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", say().switches[name]);
  return line(say().switches[name], button);
}
/** One of several. One stop for the Tab key; the arrow keys go through them and choose. */
function group(className, label, all, now, draw, choose) {
  const box = el("div", className), at = all.indexOf(now);
  box.setAttribute("role", "radiogroup");
  box.setAttribute("aria-label", label);
  box.append(...all.map((one, n) => {
    const button = el("button", "", "", { type: "button", tabIndex: n === Math.max(at, 0) ? 0 : -1, disabled: !figures.figures, onclick: () => choose(one) });
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(one === now));
    draw(button, one);
    button.onkeydown = (event) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = (n + step + all.length) % all.length;
      box.children[next].focus();
      choose(all[next]);
    };
    return button;
  }));
  return box;
}
function person(team, said) {
  const { name } = team, title = titles.get(team.lead) ?? name, look = figures.looks[name] ?? name, [mark, color] = look.split(":"), isOpen = opened === name, box = el("div", "person");
  const row = el("button", "row who", "", { type: "button", disabled: !figures.figures, onclick: () => { opened = isOpen ? "" : name; redraw(); } });
  row.setAttribute("aria-expanded", String(isOpen));
  row.setAttribute("aria-label", say().choose(title));
  row.dataset.botArea = "";
  row.append(figure(look, 28), el("span", "", title));
  row.append(icon("down"));
  box.append(row);
  if (!isOpen) return box;
  const choose = (next) => { save({ looks: { [name]: next } }); const [sign, tint] = next.split(":"); said.textContent = say().chosen(title, MARKS[sign].sign, say().colors[tint]); };
  box.append(
    group("signs", say().sign, Object.keys(MARKS), mark, (button, one) => { button.append(figure(`${one}:${color}`, 28)); button.setAttribute("aria-label", MARKS[one].sign); }, (one) => choose(`${one}:${color}`)),
    group("tints", say().color, Object.keys(COLORS), color, (button, one) => { button.style.setProperty("--tint", COLORS[one][0]); button.setAttribute("aria-label", say().colors[one]); button.title = say().colors[one]; }, (one) => choose(`${mark}:${one}`)),
  );
  return box;
}
/** Unfolds the figure of the superagent with this thread, also when it is heard of only later. */
export function showFigure(threadId) { wanted = threadId; find(); }
function find() {
  const team = wanted && teams.find((one) => one.lead === wanted);
  if (!team || !figures) return;
  opened = team.name;
  wanted = null;
  redraw();
  const row = document.querySelector('.who[aria-expanded="true"]');
  row?.focus({ preventScroll: true });
  row?.parentElement.scrollIntoView({ block: "center" });
}
/** `draw`: draws the whole page anew. `said`: what a screen reader hears. */
export function drawFigures(draw, said) {
  redraw = draw;
  if (!figures) return [];
  const activity = group("segmented", say().activity, ACTIVITIES, figures.activity, (button, one) => { button.textContent = say().activities[one]; }, (one) => save({ activity: one }));
  const trouble = el("p", "notice error", problem);
  trouble.setAttribute("role", "alert");
  return [
    el("p", "hint", say().figuresHint), toggle("figures"), line(say().activity, activity), toggle("hover"), toggle("change"), toggle("chat"),
    ...(still.matches ? [el("p", "hint", say().stillHint)] : []), ...(problem ? [trouble] : []),
    ...(teams.length > 0 ? [el("h3", "", say().who), ...teams.map((team) => person(team, said))] : []),
  ];
}
still.addEventListener("change", () => redraw());
t3.on("figures", (next) => { const told = cleanFigures(next), from = JSON.stringify(figures); if (own.isOld(told)) return; figures = told; if (JSON.stringify(figures) !== from) redraw(); find(); });
t3.on("teams", async (next) => {
  teams = next;
  redraw();
  find();
  titles = new Map((await t3.threads.list()).map((thread) => [thread.threadId, thread.title]));
  redraw();
});
