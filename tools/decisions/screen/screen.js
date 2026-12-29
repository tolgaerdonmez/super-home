// The decision page: one card per decision, answered on the card itself. It asks the server every few seconds for news.
import { markdownText, renderMarkdown } from "./markdown.js";
const $ = (selector, within = document) => within.querySelector(selector);
const el = (tag, className, text) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
};
const button = (className, text, onclick) => Object.assign(el("button", className, text), { type: "button", onclick });
/** A safe Markdown HTML element; plain text keeps its line breaks. */
const md = (tag, className, text, inline = false) => {
  const e = el(tag, className);
  e.innerHTML = renderMarkdown(text, { inline });
  return e;
};

/** A picture on a card. A press shows it large and chooses nothing. `name`: what stands beside it then. */
function picture(src, alt, name = alt) {
  const image = Object.assign(el("img"), { src, alt, title: "Büyüt" });
  image.dataset.name = name;
  const frame = el("span", "shot");
  frame.append(image);
  // Beside its option's words it says nothing new, and its title would stand in the option's name.
  if (!alt) image.setAttribute("aria-hidden", "true");
  image.onclick = (event) => { event.preventDefault(); event.stopPropagation(); enlarge(image); };
  // Inside an option the option has the keyboard; its picture is a press away for whoever sees it.
  if (alt) { image.tabIndex = 0; image.setAttribute("role", "button"); image.onkeydown = (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); enlarge(image); } }; }
  return frame;
}

/** Which picture of which card an address of ours shows. */
const pictureOf = (src) => { const [, id, which] = new URL(src, location).pathname.match(/^\/image\/([^/]+)\/(.+)$/); return { id, which }; };
/** The numbers on the pictures of a card, where the reader wrote something. */
function drawPins(card, spots) {
  for (const frame of card.querySelectorAll(".shot")) {
    const { which } = pictureOf(frame.firstChild.src);
    frame.replaceChildren(frame.firstChild, ...spots.filter((s) => s.picture === which).map((s, i) => { const pin = el("span", "pin", String(i + 1)); pin.setAttribute("aria-hidden", "true"); return putAt(pin, s); }));
  }
}
const putAt = (pin, { x, y }) => { pin.style.left = `${x}%`; pin.style.top = `${y}%`; return pin; };

/** The pictures of one card, large: zoom with two fingers, a double tap or the wheel; the next with a swipe, the arrows or the buttons. A tap on a spot takes a note there. */
function enlarge(from) {
  const all = [...from.closest(".card").querySelectorAll("img")].map((one) => ({ src: one.src, name: one.dataset.name, ...pictureOf(one.src) }));
  let now = [...from.closest(".card").querySelectorAll("img")].indexOf(from), scale = 1, x = 0, y = 0, moved = false, leaving = false, lastTap = -Infinity, gone = false;
  const box = el("dialog", "large"), stage = el("div", "stage"), image = el("img"), sheet = el("span", "sheet"), name = el("span", "name"), touches = new Map();
  const place = () => { sheet.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; sheet.style.setProperty("--small", 1 / scale); box.classList.toggle("zoomed", scale > 1); };
  /** Zooms around a point of the screen, so what is under the finger stays there. */
  function zoom(to, cx = innerWidth / 2, cy = innerHeight / 2) {
    const next = Math.min(8, Math.max(1, to)), rect = stage.getBoundingClientRect(), dx = cx - rect.left - rect.width / 2, dy = cy - rect.top - rect.height / 2;
    x = next === 1 ? 0 : dx - ((dx - x) * next) / scale;
    y = next === 1 ? 0 : dy - ((dy - y) * next) / scale;
    scale = next;
    place();
  }
  function show(by) {
    done();
    now = (now + by + all.length) % all.length;
    Object.assign(image, { src: all[now].src, alt: all[now].name });
    name.textContent = [all[now].name, all.length > 1 ? `${now + 1}/${all.length}` : ""].filter(Boolean).join(" · ");
    scale = 1; x = y = 0;
    place();
    pins();
  }

  // Notes on spots. What is typed is kept at once, like everywhere on this page.
  const { id } = all[now], hint = el("p", "hint", "Not için resimde bir noktaya dokun"), wording = decisions.find((d) => d.id === id)?.wording;
  let spots = [...(draft(id).spots ?? [])], open = null, panel = null;
  const here = () => spots.filter((s) => s.picture === all[now].which);
  function store() { keep(id, { spots: spots.filter((s) => s.text.trim()) }); cards.get(id)?.element.changed?.(); }
  function pins() {
    sheet.replaceChildren(image, ...here().map((s, i) => {
      const pin = button("pin", String(i + 1), () => write(s));
      pin.setAttribute("aria-label", `${i + 1}. nokta: ${s.text}`);
      pin.classList.toggle("open", s === open);
      return putAt(pin, s);
    }));
    hint.hidden = !takesSpots || spots.length > 0;
    box.classList.toggle("writing", Boolean(open));
  }
  /** Ends the note that is being written; an empty one was only a look. */
  function done() {
    if (!open) return;
    spots = spots.filter((s) => s.text.trim());
    open = null;
    panel.remove();
    pins();
    store();
  }
  function write(spot) {
    if (open === spot) return;
    done();
    open = spot;
    if (!spots.includes(spot)) spots.push(spot);
    const field = Object.assign(el("textarea"), { rows: 1, value: spot.text, placeholder: "Notun" }), about = [`${here().indexOf(spot) + 1}. nokta`, all[now].name].filter(Boolean).join(", ");
    field.setAttribute("aria-label", `Not: ${about}`);
    field.oninput = () => { spot.text = field.value; store(); };
    field.onkeydown = (event) => { if (event.key === "Enter" && event.metaKey) { event.preventDefault(); done(); } };
    panel = el("div", "spot");
    panel.append(el("small", "", about), field, ...(spot.text ? [button("drop", "Sil", () => { spot.text = ""; done(); })] : []), button("add", spot.text ? "Tamam" : "Ekle", done));
    box.append(panel);
    pins();
    above();
    // On a phone the keyboard would cover the picture before the spot is right.
    if (matchMedia("(pointer: fine)").matches) field.focus();
  }
  /** The panel stands above the phone's keyboard, which covers the page without making it smaller. */
  const above = () => { const view = window.visualViewport; if (panel && view) panel.style.setProperty("--keyboard", `${Math.max(0, innerHeight - view.height - view.offsetTop)}px`); };
  window.visualViewport?.addEventListener("resize", above);
  window.visualViewport?.addEventListener("scroll", above);
  function tapped(cx, cy) {
    const rect = image.getBoundingClientRect(), share = (value, from, size) => Math.round(Math.min(100, Math.max(0, ((value - from) / size) * 100)) * 10) / 10;
    write({ picture: all[now].which, x: share(cx, rect.left, rect.width), y: share(cy, rect.top, rect.height), text: "", wording });
  }
  const top = el("div", "head"), close = button("", "✕", () => box.close());
  close.setAttribute("aria-label", "Kapat");
  top.append(name, close);
  stage.append(sheet);
  box.append(stage, top, hint);
  box.setAttribute("aria-label", "Resim");
  if (all.length > 1) for (const [by, sign, label] of [[-1, "‹", "Önceki resim"], [1, "›", "Sonraki resim"]]) {
    const go = button(by < 0 ? "go before" : "go after", sign, () => show(by));
    go.setAttribute("aria-label", label);
    box.append(go);
  }

  const middle = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.hypot(a.x - b.x, a.y - b.y) }; };
  let start = null;
  stage.onpointerdown = (event) => {
    stage.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 1) { start = { x: event.clientX, y: event.clientY, onPicture: event.target === image, pin: event.target.closest(".pin") }; moved = leaving = false; }
  };
  stage.onpointermove = (event) => {
    const old = touches.get(event.pointerId);
    if (!old) return;
    if (touches.size === 2) {
      const before = middle();
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const now = middle();
      x += now.x - before.x; y += now.y - before.y;
      moved = true;
      return zoom((scale * now.far) / before.far, now.x, now.y);
    }
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) moved = true;
    // Zoomed in, a finger moves the picture; otherwise it is on its way to the next one.
    if (scale > 1) { x += event.clientX - old.x; y += event.clientY - old.y; place(); }
  };
  stage.onpointerup = (event) => {
    const alone = touches.size === 1, dx = event.clientX - start.x, dy = event.clientY - start.y;
    touches.delete(event.pointerId);
    if (!alone) { start = { x: NaN, y: NaN }; return; }
    if (moved) { if (scale === 1 && all.length > 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) show(dx < 0 ? 1 : -1); return; }
    // The second tap of two lands on the number the first one just put there.
    const twice = event.timeStamp - lastTap < 350 && (start.onPicture || start.pin?.matches(".open"));
    if (start.pin && !twice) return start.pin.click(); // the stage took the finger, so the number itself hears no click
    if (!start.onPicture && !twice) { if (open) done(); else leaving = true; return; }
    if (twice) { lastTap = -Infinity; if (open && !open.text) done(); return zoom(scale > 1 ? 1 : 2.5, event.clientX, event.clientY); }
    lastTap = event.timeStamp;
    if (takesSpots) tapped(event.clientX, event.clientY);
  };
  // Closed by the click, not when the finger lifts: the click comes after that and would choose the option underneath.
  stage.onclick = () => { if (leaving) box.close(); };
  stage.onpointercancel = (event) => { touches.delete(event.pointerId); };
  stage.addEventListener("wheel", (event) => { event.preventDefault(); if (event.ctrlKey || scale === 1) zoom(scale * Math.exp(-event.deltaY / 200), event.clientX, event.clientY); else { x -= event.deltaX; y -= event.deltaY; place(); } }, { passive: false });
  box.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === "Escape" && open) { event.preventDefault(); return done(); }
    if (event.target.matches("textarea")) return;
    if (event.key === "ArrowRight" && all.length > 1) show(1);
    if (event.key === "ArrowLeft" && all.length > 1) show(-1);
    if (event.key === "+" || event.key === "=") zoom(scale * 1.5);
    if (event.key === "-") zoom(scale / 1.5);
    if (event.key === "0") zoom(1);
  };

  // The phone's back gesture closes the picture, not the page.
  const back = () => { gone = true; box.close(); };
  history.pushState({ picture: true }, "");
  addEventListener("popstate", back);
  box.onclose = () => { done(); window.visualViewport?.removeEventListener("resize", above); window.visualViewport?.removeEventListener("scroll", above); removeEventListener("popstate", back); if (!gone) history.back(); box.remove(); };
  document.body.append(box);
  show(0);
  box.showModal();
}

let decisions = [], answered = {}, postponed = null, raw = "", theme = "", broken = 0, lost = false, writing = 0, t3Url = "";
let only = localStorage.getItem("only") ?? ""; // the superagent whose cards are shown, or all
let menu = null; // the card whose "Ertele" menu is open
let days = null; // the step card whose days are shown
let closing = null, closingWhy = ""; // the card whose "Kapat" confirmation is open, and its optional local note
let takesNotes = false, takesSpots = false; // an older server would drop them without a word
const opened = new Set(); // "id place" of the note fields that are open and still empty
const cards = new Map(); // id → { element, from }: only changed cards are drawn again, so typing is never disturbed
const finished = new Map(); // id → { decision, text, draft, kind }: answered or postponed on this page, until settled or reloaded
const problems = new Map(); // id → what went wrong
let touched = null, sent = null; // the cards the bar at the bottom speaks of: the one being answered, the one answered last
let goes = new Map(); // id → when its answer is passed on
const drafts = new Map(Object.entries(JSON.parse(localStorage.getItem("drafts") ?? "{}"))); // id → { option, text, picks, notes, spots }
const draft = (id) => drafts.get(id) ?? { option: null, text: "" };
function keep(id, change) {
  const next = { ...draft(id), ...change };
  if (next.option || next.text || Object.keys(next.picks ?? {}).length || Object.keys(next.notes ?? {}).length || next.spots?.length) drafts.set(id, next); else drafts.delete(id);
  localStorage.setItem("drafts", JSON.stringify(Object.fromEntries(drafts)));
}
const written = (notes = {}) => Object.fromEntries(Object.entries(notes).filter(([, note]) => note.trim()));
/** How many notes stand on a card, under its options and on its pictures. */
const noteCount = ({ notes, spots = [] }) => Object.keys(written(notes)).length + spots.length;
/** An agent may have changed the options since: a note whose place is gone moves to the words for the whole card. */
function fit(d) {
  const { picks = {}, notes = {}, spots = [], text } = draft(d.id), old = spots.filter((s) => s.wording !== d.wording);
  const places = new Set(d.review ? d.review.flatMap((i) => [i.id, ...i.options.map((o) => `${i.id}.${o.id}`)]) : d.options.map((o) => o.id));
  const lost = Object.keys(notes).filter((place) => !places.has(place)), gone = Object.keys(picks).filter((item) => !places.has(`${item}.${picks[item]}`));
  if (!lost.length && !gone.length && !old.length) return;
  const rest = (all, without) => Object.fromEntries(Object.entries(all).filter(([key]) => !without.includes(key)));
  keep(d.id, { picks: rest(picks, gone), notes: rest(notes, lost), spots: spots.filter((s) => !old.includes(s)), text: [text, ...lost.map((place) => notes[place]), ...old.map((s) => s.text)].filter((x) => x.trim()).join("\n") });
}

const DAY = 864e5;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (text) => new Date(`${text}T12:00:00`);
const short = (text) => day(text).toLocaleDateString("tr", { day: "numeric", month: "long" });
const isSoon = (d) => d.due && day(d.due) - Date.now() < 3 * DAY;
function postponements(due) {
  const at = (change) => { const d = new Date(); d.setHours(12, 0, 0, 0); change(d); return iso(d); };
  return [
    ["Yarın", at((d) => d.setDate(d.getDate() + 1))],
    ["Pazartesi", at((d) => d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)))],
    ["Gelecek ay", at((d) => d.setMonth(d.getMonth() + 1, 1))],
  ].filter(([, date], i, all) => all.findIndex((x) => x[1] === date) === i && !(due > iso(new Date()) && date > due));
}

function dropFinished(id) {
  if (!finished.delete(id)) return;
  cards.delete(id);
  if (sent === id) sent = null;
  if (touched === id) touched = null;
}

function take(text) {
  if (text === raw) return;
  raw = text;
  const state = JSON.parse(text);
  ({ decisions, answered = {}, broken } = state);
  postponed = state.postponed ?? null;
  if (state.t3Url) t3Url = state.t3Url;
  decisions = decisions.map((d) => ({ ...d, ...state.asked?.[d.id], joined: state.joined?.[d.id] ?? [] }));
  // Another agent's card took the place of a withdrawn one: what the reader has begun there goes on here.
  for (const d of decisions) if (d.was && drafts.has(d.was) && !drafts.has(d.id)) { drafts.set(d.id, drafts.get(d.was)); drafts.delete(d.was); localStorage.setItem("drafts", JSON.stringify(Object.fromEntries(drafts))); if (touched === d.was) touched = d.id; }
  takesNotes = Boolean(state.notes);
  takesSpots = Boolean(state.spots);
  goes = new Map(Object.entries(state.left ?? {}).map(([id, seconds]) => [id, Date.now() + seconds * 1000]));
  for (const d of decisions) dropFinished(d.id); // open again, here or elsewhere
  for (const [id, entry] of [...finished]) {
    if (decisions.some((d) => d.id === id)) { dropFinished(id); continue; }
    if (entry.kind === "later") {
      if ((postponed && !(id in postponed)) || id in answered) dropFinished(id);
    } else if (answered[id] === undefined || answered[id] === "applied") dropFinished(id);
  }
  if (!writing) {
    const keep = new Set([...decisions.map((d) => d.id), ...finished.keys()]);
    let dropped = false;
    for (const id of [...drafts.keys()]) if (!keep.has(id)) { drafts.delete(id); dropped = true; }
    if (dropped) localStorage.setItem("drafts", JSON.stringify(Object.fromEntries(drafts)));
  }
  if (closing && !decisions.some((d) => d.id === closing)) { closing = null; closingWhy = ""; }
  if (theme && theme !== state.theme) $("#theme").href = `/theme.css?${state.theme}`;
  theme = state.theme;
}

async function refresh() {
  if (writing || document.hidden) return;
  try {
    const text = await (await fetch("/api/state")).text();
    if (writing) return;
    lost = false;
    take(text);
  } catch {
    lost = true;
  }
  draw();
}

/** `done` runs before the new state is shown. */
async function write(where, body, done) {
  if (writing) return;
  writing++;
  problems.delete(body.id);
  try {
    const response = await fetch(where, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await response.text();
    if (response.ok) { take(text); done(); } else problems.set(body.id, JSON.parse(text).error);
  } catch {
    problems.set(body.id, "Kaydedilemedi: sayfaya ulaşılamıyor. T3'te Kararlar butonuna yeniden bas.");
  }
  writing--;
  draw();
}

/** What became of an answer or a question. */
const STAGES = {
  soon: "birazdan iletilecek", told: "iletildi", applied: "gereği yapıldı",
  busy: "şu an çalışıyor, işi bitince iletilecek", asking: "sohbette sana bir soru sordu, onu cevaplayınca iletilecek",
  unreachable: "henüz iletilemedi, yeniden denenecek", nobody: "açık bir thread'i yok, açılınca görecek",
};
const one = (d) => (d.worker ? `${d.agent} › ${d.worker.split(":")[0]}` : d.agent);
/** Everybody who waits for this card. */
const who = (d) => [d, ...(d.joined ?? [])].map(one).join(", ");
const agentsOf = (d) => [d, ...(d.joined ?? [])].map((x) => x.agent);

function finishedCard(id, { decision, text, draft: before }) {
  const card = el("article", "card done"), about = el("div");
  about.setAttribute("role", "status");
  about.append(md("b", "", decision.question, true), md("div", "result", text));
  if (answered[id]) about.append(el("div", "", `${who(decision)}: ${STAGES[answered[id]]}`));
  if (problems.has(id)) about.append(el("p", "problem", problems.get(id)));
  card.append(about);
  if (answered[id] !== "applied") card.append(button("button", "Geri al", () => write("/api/undo", { id }, () => { keep(id, before); touched = id; })));
  return card;
}

const PEN = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5l2 2M3 13l.6-2.6 7.9-7.9a1.4 1.4 0 0 1 2 2L5.6 12.4z"/></svg>';

/** A quiet button that opens a field for a note at one place of the card. `about`: the words of that place. `small`: the button is only a pen, and its field, which stands elsewhere, carries those words. */
function noteAt(d, place, about, changed, small = false) {
  const key = `${d.id} ${place}`, value = draft(d.id).notes?.[place] ?? "";
  const field = Object.assign(el("textarea", "note"), { rows: 1, value, placeholder: "Notun" });
  const holder = small ? el("label", "note-for") : field;
  if (small) holder.append(md("span", "", about, true), field);
  field.dataset.place = place;
  field.setAttribute("aria-label", `Not: ${about}`);
  const toggle = button(small ? "pen" : "pen named", null, () => {
    if (!holder.hidden && !field.value.trim()) return close();
    opened.add(key);
    show();
    field.focus();
  });
  toggle.innerHTML = PEN;
  const name = el("span");
  if (!small) toggle.append(name);
  function show() {
    const has = Boolean(field.value.trim());
    holder.hidden = !field.value && !opened.has(key);
    toggle.classList.toggle("has", has);
    name.textContent = holder.hidden ? "Not ekle" : has ? "Notun" : "Vazgeç";
    toggle.setAttribute("aria-expanded", !holder.hidden);
    toggle.setAttribute("aria-label", `${holder.hidden ? "Not ekle" : has ? "Notun" : "Notu kapat"}: ${about}`);
    toggle.title = holder.hidden ? "Not ekle" : "";
  }
  function close() { opened.delete(key); keep(d.id, { notes: rest() }); field.value = ""; show(); changed(); toggle.focus(); }
  const rest = () => { const { [place]: _, ...others } = draft(d.id).notes ?? {}; return others; };
  field.oninput = () => { if (field.value) opened.add(key); keep(d.id, { notes: field.value ? { ...rest(), [place]: field.value } : rest() }); show(); changed(); };
  // Escape belongs to the field here; on the card it would take the pick back.
  field.onkeydown = (event) => { if (event.key !== "Escape") return; event.stopPropagation(); if (field.value.trim()) toggle.focus(); else close(); };
  show();
  return { toggle, field: holder };
}

function openCard(d, place) {
  fit(d);
  const card = el("article", "card"), mine = draft(d.id);
  const finish = (text) => () => { finished.set(d.id, { decision: d, text, draft: draft(d.id), kind: "answer" }); keep(d.id, { option: null, text: "", picks: {}, notes: {}, spots: [] }); for (const key of opened) if (key.startsWith(`${d.id} `)) opened.delete(key); menu = null; sent = d.id; };

  const top = el("div", "top"), postpone = el("div", "menu"), actions = el("div", "actions");
  if (d.due) top.append(el("span", isSoon(d) ? "soon" : "", short(d.due)), el("span", "", "·"));
  const names = el("span", "names");
  for (const x of [d, ...d.joined]) {
    const from = x.talk ? Object.assign(el("a", "from", one(x)), { href: `/thread/${x.id}`, target: "_blank", rel: "noreferrer" }) : el("span", "", one(x));
    if (x.worker) from.title = `${x.worker}: sohbetini aç`;
    names.append(...(names.childNodes.length ? [", "] : []), from);
  }
  top.append(names);
  if (place) top.append(el("span", "", "·"), Object.assign(el("span", "place", place), { title: "Aynı işin kararları" }));
  top.append(el("span", "space"), actions);
  // What was typed stays for the day the card comes back.
  const postponeTo = (until, text) => write("/api/later", { id: d.id, wording: d.wording, until }, () => { finished.set(d.id, { decision: d, text, draft: draft(d.id), kind: "later" }); menu = days = null; });
  const toggle = button("button", "Ertele", () => { menu = menu === d.id ? null : d.id; closing = null; days = null; closingWhy = ""; draw(); $(menu ? ".popup button" : ".menu > button", cards.get(d.id).element)?.focus(); });
  toggle.setAttribute("aria-expanded", menu === d.id);
  if (!d.step) postpone.append(toggle); // a step has its own row for this
  if (menu === d.id) {
    const popup = el("div", "popup");
    popup.append(...postponements().map(([name, until]) => {
      const choice = button("", name, () => postponeTo(until, `${short(until)} gününe ertelendi`));
      choice.append(el("span", "", short(until)));
      return choice;
    }));
    postpone.append(popup);
  }
  // Closing sends nothing to any agent; it is confirmed because there is no undo.
  const closeToggle = button("button close-toggle", "Kapat", () => {
    const opening = closing !== d.id;
    closing = opening ? d.id : null; closingWhy = ""; menu = days = null;
    draw();
    $(opening ? ".close-confirm .close-cancel" : ".close-toggle", cards.get(d.id).element)?.focus();
  });
  closeToggle.setAttribute("aria-expanded", closing === d.id);
  closeToggle.setAttribute("aria-controls", `close-${d.id}`);
  actions.append(closeToggle, postpone);

  const question = md("h3", "", d.question);
  question.id = `q-${d.id}`;
  card.setAttribute("aria-labelledby", question.id);
  card.append(top, question, md("div", "why", d.why));
  if (closing === d.id) {
    const confirm = el("div", "close-confirm");
    confirm.id = `close-${d.id}`;
    confirm.setAttribute("role", "group");
    confirm.setAttribute("aria-label", "Kartı kapat");
    const note = Object.assign(el("input"), { type: "text", value: closingWhy, placeholder: "İsteğe bağlı not (sana kalır)", maxLength: 240 });
    note.setAttribute("aria-label", "Kapatma notu (isteğe bağlı, yalnız sende kalır)");
    note.oninput = () => { closingWhy = note.value; };
    note.onkeydown = (event) => { if (event.key === "Escape") { event.stopPropagation(); closing = null; closingWhy = ""; draw(); $(".close-toggle", cards.get(d.id).element)?.focus(); } };
    const go = button("button close-go", "Kapat", () => {
      const why = closingWhy.trim();
      write("/api/dismiss", { id: d.id, ...(why ? { why } : {}) }, () => {
        keep(d.id, { option: null, text: "", picks: {}, notes: {}, spots: [] });
        for (const key of opened) if (key.startsWith(`${d.id} `)) opened.delete(key);
        closing = null; closingWhy = ""; menu = days = null; dropFinished(d.id);
      });
    });
    const cancel = button("button close-cancel", "Vazgeç", () => { closing = null; closingWhy = ""; draw(); $(".close-toggle", cards.get(d.id).element)?.focus(); });
    const row = el("div", "close-actions");
    row.append(go, cancel);
    confirm.append(el("p", "", "Agent'a bir şey gönderilmez; kart kapanır."), note, row);
    card.append(confirm);
  }
  if (d.joined.length) card.append(...d.joined.map((x) => md("div", "why also", `${one(x)}: ${x.why}`)));
  if (d.changed) card.append(md("div", "why changed", `Yeniden soruluyor, çünkü: ${d.changed}`));
  if (d.files.length) {
    const files = el("div", "files");
    files.append(...d.files.map((name, i) => Object.assign(el("a", "", name), { href: `/file/${d.id}/${i}`, target: "_blank", rel: "noreferrer" })));
    card.append(files);
  }
  if (d.images) {
    const images = el("div", "images");
    for (let i = 0; i < d.images; i++) images.append(picture(`/image/${d.id}/${i}`, `Karara ait resim ${i + 1}`));
    card.append(images);
  }

  if (d.html?.length) {
    const box = el("div", "html-notes");
    for (let i = 0; i < d.html.length; i++) {
      const h = d.html[i], item = el("div", "html-note");
      item.append(el("p", "html-caption", h.caption || h.title));
      const links = el("div", "html-links");
      links.append(Object.assign(el("a", "", "Statik görünüm (scriptsiz)"), { href: `/html-file/${d.id}/${i}`, target: "_blank", rel: "noreferrer" }));
      links.append(Object.assign(el("a", "", "T3 Code'da aç"), { href: t3Url || location.origin, target: "_blank", rel: "noreferrer" }));
      item.append(links);
      box.append(item);
    }
    card.append(box);
  }

  const options = el("div", "options");
  if (d.options.length) {
    options.setAttribute("role", "group");
    options.setAttribute("aria-labelledby", question.id);
    for (const o of d.options) {
      // Pressing the chosen one again sends it, with the note if there is one.
      const option = button("option", null, () => {
        if (draft(d.id).option === o.id) return send.click();
        keep(d.id, { option: o.id });
        mark();
      });
      option.dataset.id = o.id;
      const text = el("span", "text");
      text.append(md("span", "label", o.label, true));
      if (o.id === d.recommended) text.append(el("span", "recommended", "Önerilen"));
      text.append(el("span", "again", "Göndermek için yeniden bas"));
      if (o.detail) text.append(md("span", "detail", o.detail));
      if (o.html) text.append(el("span", "html-option-caption", o.html.caption || o.html.title));
      if (o.image) text.append(picture(`/image/${d.id}/option/${o.id}`, "", o.label));
      option.append(el("span", "radio"), text);
      if (!takesNotes) { options.append(option); continue; }
      const { toggle, field } = noteAt(d, o.id, o.label, mark), row = el("div", "with-note");
      row.append(option, toggle, field);
      options.append(row);
    }
    if (d.step) {
      const later = button("option", null, () => { days = days === d.id ? null : d.id; closing = null; menu = null; closingWhy = ""; draw(); $(days ? ".days button" : ".option.later", cards.get(d.id).element)?.focus(); });
      later.classList.add("later");
      later.setAttribute("aria-expanded", days === d.id);
      later.append(el("span", "radio"), Object.assign(el("span", "text")));
      later.lastChild.append(el("span", "label", "Şu gün yapacağım"), el("span", "detail", "Kart o gün geri gelir"));
      options.append(later);
      if (days === d.id) {
        const row = el("div", "days"), pick = (until) => postponeTo(until, `${short(until)} günü yapacaksın, kart o gün geri gelir`);
        row.append(...postponements(d.due).map(([name, until]) => { const b = button("button", name, () => pick(until)); b.append(el("span", "", short(until))); return b; }));
        const other = el("label", "button", "Başka gün"), date = Object.assign(el("input"), { type: "date", min: iso(new Date(Date.now() + DAY)) });
        const go = button("button go", "Tamam", () => pick(date.value));
        go.hidden = true;
        date.oninput = () => { go.hidden = !date.value || !date.checkValidity(); };
        other.append(date);
        row.append(other, go);
        options.append(row);
      }
    }
    card.append(options);
  }
  if (d.review) {
    const list = el("div", "review");
    for (const item of d.review) {
      const row = el("div", "item"), choices = el("div", "choices"), name = md("div", "asked", item.question);
      name.id = `i-${d.id}-${item.id}`;
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-labelledby", name.id);
      const picked = () => draft(d.id).picks?.[item.id] ?? item.recommended;
      const fields = [];
      const show = () => { for (const c of choices.querySelectorAll(".choice")) c.setAttribute("aria-pressed", c.dataset.id === picked()); row.classList.toggle("changed-item", picked() !== item.recommended); };
      for (const o of item.options) {
        const choice = button("choice", null, () => {
          const { [item.id]: _, ...rest } = draft(d.id).picks ?? {};
          keep(d.id, { picks: o.id === item.recommended ? rest : { ...rest, [item.id]: o.id } });
          show(); mark();
        });
        choice.dataset.id = o.id;
        if (o.image) choice.append(picture(`/image/${d.id}/item/${item.id}/${o.id}`, "", `${item.question} ${o.label}`));
        choice.append(md("span", "label", o.label, true));
        if (o.detail) choice.append(md("span", "detail", o.detail));
        if (o.html) choice.append(el("span", "html-option-caption", o.html.caption || o.html.title));
        if (!takesNotes) { choices.append(choice); continue; }
        const { toggle, field } = noteAt(d, `${item.id}.${o.id}`, o.label, mark, true), pair = el("div", "pair");
        pair.append(choice, toggle);
        choices.append(pair);
        fields.push(field);
      }
      show();
      row.append(name, choices, ...fields);
      if (takesNotes) { const { toggle, field } = noteAt(d, item.id, item.question, mark); row.append(toggle, field); }
      list.append(row);
    }
    card.append(list);
  }
  if (d.thread.length) {
    const talk = el("div", "talk");
    talk.append(...d.thread.map((line) => md("div", `line ${line.from}`, line.text)));
    if (d.thread.at(-1).from === "user") talk.append(el("div", "waiting", `${one(d)}: ${STAGES[d.progress]}. Cevabı burada çıkar.`));
    card.append(talk);
  }

  const words = Object.assign(el("textarea"), { rows: 1, value: mine.text, placeholder: d.options.length || d.review ? "Not ekle ya da başka bir cevap yaz" : "Cevabını yaz" });
  words.dataset.place = "";
  words.setAttribute("aria-label", words.placeholder);
  const ask = button("button ask", "Sor", () => write("/api/ask", { id: d.id, wording: d.wording, text: draft(d.id).text }, () => keep(d.id, { text: "" })));
  ask.title = "Soru olarak gönder, karar açık kalır";
  const send = button("send", null, () => {
    const { option, text, picks = {}, notes: all, spots = [] } = draft(d.id), changed = Object.keys(picks).length;
    const notes = written(all), count = noteCount(draft(d.id)), noted = count && `${count} not`;
    if (d.review) return write("/api/answer", { id: d.id, wording: d.wording, option: null, words: text, picks, notes, spots }, finish([changed ? `${changed} seçim değişti, gerisi böyle kalsın` : count ? "" : "Hepsi böyle olsun", noted, text.trim()].filter(Boolean).join(", ")));
    const chosen = d.options.find((o) => o.id === option);
    return write("/api/answer", { id: d.id, wording: d.wording, option: chosen ? option : null, words: text, notes, spots }, finish([chosen?.label, noted, text.trim()].filter(Boolean).join(", ")));
  });
  send.title = "Gönder (⌘↵)";
  send.setAttribute("aria-label", "Kararı gönder");
  send.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>';
  const whole = d.review && button("button go", "", () => send.onclick());
  function check() {
    const { option, text, picks = {}, spots = [] } = draft(d.id), changes = Object.keys(picks).length, count = noteCount(draft(d.id));
    drawPins(card, spots);
    if (whole) whole.textContent = changes || count ? `${[changes && `${changes} değişiklik`, count && `${count} not`].filter(Boolean).join(" ve ")}${count ? "la" : "le"} gönder` : "Hepsi böyle olsun";
    for (const o of options.querySelectorAll(".option")) if (o.dataset.id) o.setAttribute("aria-pressed", o.dataset.id === option);
    send.disabled = !d.review && !d.options.some((o) => o.id === option) && !text.trim() && !count;
    ask.hidden = !text.trim();
  }
  /** The reader did something here: the bar follows. */
  function mark() { touched = d.id; check(); drawBar(); }
  card.changed = mark; // what is written on a large picture
  words.oninput = () => { keep(d.id, { text: words.value }); mark(); };
  card.onkeydown = (e) => { if (e.key === "Enter" && e.metaKey && !send.disabled) { e.preventDefault(); send.click(); }
    if (e.key === "Escape" && !menu && !closing && !days && draft(d.id).option) { keep(d.id, { option: null }); mark(); }
  };
  check();
  const box = el("div", "box");
  box.append(words, ask, ...(whole ? [] : [send]));
  card.append(box);
  if (whole) card.append(whole);
  if (problems.has(d.id)) { const problem = el("p", "problem", problems.get(d.id)); problem.setAttribute("role", "alert"); card.append(problem); }
  return card;
}

/** The words and the thin line that say how long an answer still waits here. A new answer to the same agent makes it longer. */
let whole = 0;
function countDown() {
  const line = $(".bar i"), words = line && $(".bar small"), left = Math.ceil(((goes.get(sent) ?? 0) - Date.now()) / 1000);
  if (!line) return;
  if (line.dataset.id !== sent || left > whole) { whole = Math.max(left, 1); line.dataset.id = sent; }
  words.textContent = left <= 0 ? STAGES.soon : left > 90 ? `${Math.ceil(left / 60)} dakika sonra iletilecek` : `${left} saniye sonra iletilecek`;
  line.style.width = `${Math.max(0, left / whole) * 100}%`;
}
setInterval(countDown, 1000);

/** On a phone the answer stays in reach of the thumb, however long the card is: what is chosen, then what can still be taken back. */
function drawBar() {
  const bar = $(".bar"), d = decisions.find((x) => x.id === touched && (!only || agentsOf(x).includes(only))), card = d && cards.get(d.id)?.element, end = finished.get(sent);
  const send = card?.querySelector(".send, .card > .go"), { option, text = "", picks = {} } = draft(touched), count = noteCount(draft(touched));
  const answering = send && !send.disabled && (option || text.trim() || count || Object.keys(picks).length);
  const takeBack = !answering && end && answered[sent] === "soon" ? cards.get(sent)?.element.querySelector("button") : null;
  bar.hidden = !answering && !takeBack;
  if (bar.hidden) return;
  const what = answering ? (d.review ? send.textContent : [d.options.find((o) => o.id === option)?.label, count && `${count} not`, text.trim()].filter(Boolean).map(markdownText).join(", ")) : markdownText(end.text);
  const about = answering ? problems.get(d.id) ?? markdownText(d.question) : markdownText(end.decision.question), from = JSON.stringify([touched, sent, Boolean(answering), what, about]);
  if (bar.dataset.from === from) return;
  bar.dataset.from = from;
  const words = el("div", "what");
  words.append(el("small", answering && problems.has(d.id) ? "problem" : "", about), el("b", "", what));
  if (!answering) {
    bar.replaceChildren(el("i"), words, button("button", "Geri al", () => cards.get(sent)?.element.querySelector("button")?.click()));
    return countDown();
  }
  const pen = button("pen", null, () => {
    const now = cards.get(d.id).element, own = option && takesNotes ? $(`.option[data-id="${option}"]`, now)?.parentElement : null, field = own ? $(".note", own) : $(".box textarea", now);
    if (field.hidden) $(".pen", own).click(); else field.focus();
  });
  pen.innerHTML = PEN;
  pen.setAttribute("aria-label", "Not ekle");
  bar.replaceChildren(words, pen, button("go", "Gönder", async () => {
    await $(".send, .card > .go", cards.get(d.id).element).onclick();
    // The card is one line now; without this the next one may start above the screen.
    if (finished.has(d.id)) { const { element } = cards.get(d.id), head = $("header").offsetHeight; if (element.getBoundingClientRect().top < head) scrollTo(0, scrollY + element.getBoundingClientRect().top - head - 8); }
  }));
}

/** The card for one decision: the one on screen, unless something about it changed. */
function cardFor(d, place) {
  const end = finished.get(d.id), old = cards.get(d.id);
  const from = JSON.stringify([end ? [end.text, answered[d.id]] : [d, place, takesNotes], menu === d.id, days === d.id, closing === d.id, problems.get(d.id), iso(new Date())]);
  if (old?.from === from) return old.element;
  const words = old?.element.contains(document.activeElement) && document.activeElement.matches("textarea") ? document.activeElement : null;
  const typing = words && [words.selectionStart, words.selectionEnd];
  const element = end ? finishedCard(d.id, end) : openCard(d, place);
  cards.set(d.id, { element, from });
  if (typing) queueMicrotask(() => { const now = [...element.querySelectorAll("textarea")].find((t) => t.dataset.place === words.dataset.place); if (now) { now.focus({ preventScroll: true }); now.setSelectionRange(...typing); } });
  return element;
}

/** One button per superagent that waits for something, and one for all. */
function drawFilter() {
  const counts = new Map([["", decisions.length]]);
  for (const agent of [...decisions.flatMap(agentsOf), ...(only ? [only] : [])].sort()) counts.set(agent, decisions.filter((d) => agentsOf(d).includes(agent)).length);
  const filter = $(".filter"), from = JSON.stringify([[...counts], only]);
  if (filter.dataset.from === from) return;
  filter.dataset.from = from;
  const focused = document.activeElement?.closest(".filter button")?.dataset.agent;
  filter.replaceChildren(...[...counts].map(([agent, count]) => {
    const b = button("", agent || "Tümü", () => { only = agent; localStorage.setItem("only", only); menu = null; draw(); scrollTo(0, 0); });
    b.dataset.agent = agent;
    b.setAttribute("aria-pressed", agent === only);
    b.append(el("span", "count", count));
    return b;
  }));
  if (focused !== undefined) [...filter.children].find((b) => b.dataset.agent === focused)?.focus();
}

function draw() {
  drawFilter();
  document.title = decisions.length ? `Kararlar (${decisions.length})` : "Kararlar";
  const notice = $(".notice");
  notice.textContent = lost ? "Sayfaya ulaşılamıyor. T3'te Kararlar butonuna yeniden bas." : broken ? `${broken} karar dosyası okunamadı. Superagent'a sor.` : "";
  notice.hidden = !notice.textContent;

  const all = decisions
    .filter((d) => !only || agentsOf(d).includes(only))
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "") || a.id.localeCompare(b.id));
  // Cards of one task stand together, in the order they were asked, where its oldest one stands.
  const job = (d) => `${d.agent}/${d.task}`, jobs = [...new Set(all.map(job))];
  all.sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || jobs.indexOf(job(a)) - jobs.indexOf(job(b)));
  const wanted = [
    ["Acil", all.filter((d) => d.urgent)],
    ["Tarihi olanlar", all.filter((d) => !d.urgent && d.due)],
    ["Tarihi olmayanlar", all.filter((d) => !d.urgent && !d.due)],
  ].flatMap(([name, items]) => (items.length ? [name, ...items] : []));
  const places = new Map(wanted.map((d) => {
    const same = wanted.filter((x) => x.id && job(x) === job(d) && x.urgent === d.urgent && x.due === d.due);
    return [d, same.length > 1 ? `${same.indexOf(d) + 1}/${same.length}` : ""];
  }));
  const main = $("main");
  const elements = wanted.map((x) => (typeof x === "string" ? [...main.children].find((c) => c.matches(".group") && !c.matches(".settled-heading") && c.textContent === x) ?? el("h2", "group", x) : cardFor(x, places.get(x))));
  if (!all.length) {
    const empty = $(".empty", main) ?? el("p", "empty");
    empty.textContent = only ? `${only} senden bir karar beklemiyor.` : "Bekleyen karar yok.";
    elements.push(empty);
  }
  const done = [...finished.values()].map((f) => f.decision).filter((d) => !only || agentsOf(d).includes(only));
  if (done.length) {
    let settled = $(".settled", main);
    if (!settled) settled = el("section", "settled");
    let heading = settled.querySelector(".settled-heading");
    if (!heading) heading = el("h2", "group settled-heading");
    heading.textContent = "Az önce cevaplananlar";
    const doneElements = [heading, ...done.map((d) => cardFor(d, ""))];
    for (const old of [...settled.children]) if (!doneElements.includes(old)) old.remove();
    doneElements.forEach((e, i) => { if (settled.children[i] !== e) settled.insertBefore(e, settled.children[i] ?? null); });
    elements.push(settled);
  }
  // Old cards go first, so the others stay where they are: an element that is moved loses the focus.
  for (const old of [...main.children]) if (!elements.includes(old)) old.remove();
  elements.forEach((e, i) => { if (main.children[i] !== e) main.insertBefore(e, main.children[i] ?? null); });
  drawBar();
}

addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (menu) {
    const id = menu;
    menu = null;
    draw();
    $(".menu > button", cards.get(id).element)?.focus();
    return;
  }
  if (closing) {
    const id = closing;
    closing = null; closingWhy = "";
    draw();
    $(".close-toggle", cards.get(id).element)?.focus();
  }
});
addEventListener("click", (e) => { if (menu && !e.target.closest(".menu")) { menu = null; draw(); } });
document.addEventListener("visibilitychange", refresh);
setInterval(refresh, 3000);
await refresh();
