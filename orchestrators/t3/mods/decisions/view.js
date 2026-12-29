// The cards, as on the decision page (tools/decisions/screen/screen.js): choose, press again to send, take back.
import { unknownIn } from "./kinds.js";
import { problemTextIn, say as wordsSay, wordsIn } from "./words.js";

const el = (tag, className = "", text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
};
const button = (className, text, onclick) => Object.assign(el("button", className, text), { type: "button", onclick });
const icon = (name) => el("i", `icon-${name}`);

const DAY = 864e5;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (text) => new Date(`${text}T12:00:00`);

function cleanStoredViews() {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith("decisions:view:v1:")) continue;
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) || "null");
        if (!saved || !("finished" in saved)) continue;
        const { finished: _finished, ...rest } = saved;
        sessionStorage.setItem(key, JSON.stringify(rest));
      } catch { /* ignore malformed storage */ }
    }
  } catch { /* private mode */ }
}

export function makeView(env = {}) {
  const t3 = env.io ?? globalThis.t3;
  const languageOf = env.languageOf ?? (() => globalThis.t3?.language ?? globalThis.navigator?.language);
  const say = env.say ?? wordsSay;
  const explain = (error) => problemTextIn(error, env.languageOf ? languageOf() : undefined);
  const idPrefix = env.idPrefix ?? "";
  const visualsStore = env.visualsStore ?? null;
  const mark = typeof env.markdown === "function" ? env.markdown : null;
  /** A slot T3 Code's own ChatMarkdown renders, or plain text in the iframe places. */
  const mdInto = (element, text, opts = {}) => {
    if (typeof text !== "string") throw new TypeError("Decision text must be a string");
    if (mark) mark(element, text, opts);
    else element.textContent = text;
    return element;
  };
  const md = (tag, className, text, opts = {}) => mdInto(el(tag, className), text, opts);
  const visualFigure = (h, label) => {
    const figure = el("figure", "html-visual"), slot = el("div", "html-slot");
    if (label) figure.dataset.option = label;
    figure.dataset.attachment = h.attachmentId;
    figure.append(slot, el("figcaption", "html-caption", h.caption || h.title));
    visualsStore?.add(slot, h);
    return figure;
  };
  const persistKey = env.persistKey ? `decisions:view:v1:${env.persistKey}` : null;
  let persistQueued = false;
  const persistSoon = () => {
    if (!persistKey || persistQueued) return;
    persistQueued = true;
    queueMicrotask(() => {
      persistQueued = false;
      try { sessionStorage.setItem(persistKey, JSON.stringify({ drafts: [...drafts], opened: [...opened] })); } catch { /* private mode */ }
    });
  };
  const short = (text) => day(text).toLocaleDateString(say().locale, { day: "numeric", month: "long" });
  /** `due`: a step isn't put off beyond the day it is needed. */
  function postponements(due) {
    const at = (change) => { const d = new Date(); d.setHours(12, 0, 0, 0); change(d); return iso(d); };
    return [
      [say().tomorrow, at((d) => d.setDate(d.getDate() + 1))],
      [say().monday, at((d) => d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)))],
      [say().nextMonth, at((d) => d.setMonth(d.getMonth() + 1, 1))],
    ].filter(([, date], i, all) => all.findIndex((one) => one[1] === date) === i && !(due > iso(new Date()) && date > due));
  }
  /** What became of an answer or a question. */
  const stageText = (stage) => say().stages[stage] ?? stage;
  const who = (d) => (d.worker ? `${d.agent} › ${d.worker.split(":")[0]}` : d.agent);

  const drafts = new Map(); // id → { option, picks, words }: not sent yet
  const finished = new Map(); // id → { decision, text, before, kind }: answered or postponed here, until settled or reloaded
  const problems = new Map(); // id → what went wrong
  const unopened = new Map(); // id → an address the reader has to copy
  const pictures = new Map(); // "<id>/<which>" → promise of a data address
  const cards = new Map(); // id → { element, from }: only what changed is drawn again, so typing is never disturbed
  /** The one open menu: a card's id, and whether it is the row of days of a step. */
  /** What the page around the cards says about their look. */
  const face = { roomy: false, /** Without it the answer is written in T3 Code's own box, and the page around sends it: `answerOf`. */ field: true, /** The page folds a card into a row. */ fold: null, /** Little room: a note's button is only its pen. */ tight: false };
  let menu = null, closing = null, closingWhy = "", writing = false, writingFor = null, redraw = () => {};
  const onChange = (draw) => { redraw = draw; };
  const finishedOnes = () => [...finished.values()].map((one) => one.decision);
  const draft = (id) => ({ option: null, picks: {}, words: "", notes: {}, ...drafts.get(id) });
  const noted = (id) => Object.fromEntries(Object.entries(draft(id).notes).filter(([, note]) => note.trim() !== ""));
  /** The note fields that are open and still empty: "<id> <place>". */
  const opened = new Set();
  /** When each was asked and for which work. It outlives the decision, so what is answered keeps its place. */
  const askedAt = {};
    if (persistKey) {
      cleanStoredViews();
      try {
        const saved = JSON.parse(sessionStorage.getItem(persistKey) || "null");
        if (saved) {
          for (const [k, v] of saved.drafts ?? []) drafts.set(k, v);
          for (const k of saved.opened ?? []) opened.add(k);
        }
      } catch { /* ignore malformed storage */ }
    }
    const notify = () => {
    const active = document.activeElement, fieldId = active?.classList?.contains("words") && active instanceof HTMLTextAreaElement ? active.id : null;
    persistSoon(); redraw();
    // Redraws after an async answer/later must not drop keyboard focus out of a field the reader is typing in.
    if (fieldId) { const next = document.getElementById(fieldId); if (next instanceof HTMLTextAreaElement && next !== active && next.isConnected) { next.focus({ preventScroll: true }); const end = next.value.length; next.setSelectionRange(end, end); } }
  };
  /** Urgent first, then by the day it is needed. Decisions of one piece of work stand together, in the order they were asked. */
  function inOrder(decisions, { asked = {} }) {
    Object.assign(askedAt, asked);
    const at = (d) => askedAt[d.id]?.at ?? "", job = jobOf, all = [...decisions].sort((a, b) => at(a).localeCompare(at(b)) || a.id.localeCompare(b.id)), jobs = [...new Set(all.map(job))];
    return all.sort((a, b) => Number(b.urgent === true) - Number(a.urgent === true) || (a.due ?? "9").localeCompare(b.due ?? "9") || jobs.indexOf(job(a)) - jobs.indexOf(job(b)));
  }
  const jobOf = (d) => { const task = askedAt[d.id]?.task; return task ? `${d.agent}/${task}` : `${d.agent} ${d.id}`; };
  /** "2/5" among those of the same work that stand beside it, or "". */
  function placeIn(d, all) {
    const same = all.filter((one) => jobOf(one) === jobOf(d) && one.urgent === d.urgent && one.due === d.due);
    return same.length > 1 ? `${same.findIndex((one) => one.id === d.id) + 1}/${same.length}` : "";
  }
  const keep = (id, change) => { drafts.set(id, { ...draft(id), ...change }); persistSoon(); };

  async function write(what, body, done) {
    if (writing && writingFor === body.id) return false;
    // A command on another card must not be dropped while an earlier card's write is refreshing state.
    while (writing && writingFor !== body.id) await new Promise((done) => setTimeout(done, 15));
    if (writing) return false;
    writing = true; writingFor = body.id;
    let isDone = false;
    problems.delete(body.id);
    try { await t3.call(what, body); done?.(); isDone = true; } catch (error) { problems.set(body.id, explain(error)); }
    writing = false; writingFor = null;
    notify();
    // T3 Code keeps what stands in the fields; now it stands there no more.
    dispatchEvent(new Event("input"));
    return isDone;
  }
  /** Of a card without a field: whether it can be sent without a word, choosing, and sending. */
  const answers = new WeakMap();
  const answerOf = (card) => answers.get(card);
  /** Whether something in it is chosen or written and not sent. */
  const isBegun = (id) => { const { option, picks, words } = draft(id); return option !== null || Object.keys(picks).length > 0 || words.trim() !== "" || Object.keys(noted(id)).length > 0; };
  /** It is sent, so the card starts empty. */
  const forget = (id) => { drafts.delete(id); cards.delete(id); for (const key of opened) if (key.startsWith(`${id} `)) opened.delete(key); };
  /** Closing a card sends nothing to an agent: confirm first, with an optional local note. */
  function closeConfirm(d) {
    const box = el("div", "close-confirm");
    box.id = `${idPrefix}dismiss-${d.id}`;
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", say().dismiss);
    const field = Object.assign(el("input"), { type: "text", value: closingWhy, placeholder: say().dismissNote, maxLength: 240 });
    field.setAttribute("aria-label", say().dismissNoteLabel);
    field.oninput = () => { closingWhy = field.value; };
    const cancel = () => {
      closing = null; closingWhy = ""; notify();
      cards.get(d.id)?.element.querySelector(".close-toggle")?.focus();
    };
    field.onkeydown = (event) => { if (event.key !== "Escape") return; event.stopPropagation(); event.preventDefault(); cancel(); };
    const go = button("ghost small close-go", say().dismiss, () => {
      const why = closingWhy.trim();
      void write("dismiss", { id: d.id, wording: d.wording, ...(why ? { why } : {}) }, () => {
        closing = null; closingWhy = ""; menu = null; finished.delete(d.id); forget(d.id);
      });
    });
    const keep = button("ghost small close-cancel", say().dismissCancel, cancel);
    const actions = el("div", "close-actions");
    actions.append(go, keep);
    box.append(el("p", "", say().dismissConfirm), field, actions);
    return box;
  }
  /** Shows a card's pictures large, starting with this one. */
  function enlarge(image) {
    const all = [...(image?.closest(".card")?.querySelectorAll("img") ?? [])].filter((one) => one.src);
    if (all.includes(image)) void t3.pictures?.(all.map((one) => ({ src: one.src, name: one.dataset.name || one.alt })), all.indexOf(image));
  }
  /** The picture of the option that has the keyboard, else of the chosen one, else the card's first. */
  const pictureAt = (target, card) => target.closest("button")?.querySelector("img") ?? card.querySelector('.answer[aria-pressed="true"] img') ?? card.querySelector("img");
  /** `name`: what stands beside it when it is shown large. */
  function picture(id, which, alt, name = alt) {
    const image = Object.assign(el("img"), { alt, title: say().enlarge, onclick: (event) => { event.preventDefault(); event.stopPropagation(); enlarge(image); } }), key = `${id}/${which}`;
    image.dataset.name = name;
    // Beside its option's words it says nothing new, and its title would stand in the option's name.
    if (!alt) image.setAttribute("aria-hidden", "true");
    if (!pictures.has(key)) pictures.set(key, t3.call("image", { id, which }));
    pictures.get(key).then((address) => { image.src = address; }, () => { pictures.delete(key); image.replaceWith(el("span", "problem", say().noPicture)); });
    return image;
  }

  /** T3 Code opens it in its own browser. If that fails, the address can be copied. */
  const open = async (id, address) => {
    unopened.delete(id);
    try { await t3.openLink(address); } catch { unopened.set(id, address); }
    notify();
  };
  function addressBox(address) {
    const box = el("div", "address"), field = Object.assign(el("input"), { readOnly: true, value: address });
    field.setAttribute("aria-label", say().notOpened);
    field.onfocus = () => field.select();
    const copy = button("ghost small", say().copy, () => { field.focus(); field.select(); if (document.execCommand("copy")) copy.textContent = say().copied; });
    box.append(el("span", "", say().notOpened), field, copy);
    return box;
  }
  function finishedCard({ decision: d, text, before }, stage) {
    const card = el("article", "card done"), about = el("div");
    about.setAttribute("role", "status");
    about.append(mdInto(el("b"), d.question, { inline: true }), mdInto(el("div", "result"), text));
    if (stage) about.append(el("div", "", `${who(d)}: ${stageText(stage)}`));
    if (problems.has(d.id)) about.append(el("p", "notice error problem", problems.get(d.id)));
    card.append(about);
    if (closing === d.id) card.append(closeConfirm(d));
    if (stage !== "applied") card.append(button("ghost small", say().undo, () => write("undo", { id: d.id }, () => { finished.delete(d.id); drafts.set(d.id, before); cards.delete(d.id); })));
    if (stage !== "applied") {
      const dismiss = button("ghost small close-toggle", say().dismiss, () => {
        const opening = closing !== d.id;
        closing = opening ? d.id : null; closingWhy = ""; menu = null;
        notify();
        cards.get(d.id)?.element.querySelector(opening ? ".close-confirm .close-cancel" : ".close-toggle")?.focus();
      });
      dismiss.title = say().dismissTitle;
      dismiss.setAttribute("aria-expanded", String(closing === d.id));
      dismiss.setAttribute("aria-controls", `${idPrefix}dismiss-${d.id}`);
      card.append(dismiss);
    }
    return wireLinks(card, d.id);
  }
  function foldButton(id) {
    const one = button("ghost square tiny fold", null, () => face.fold(id));
    one.append(icon("chevron-up"));
    one.title = say().fold;
    one.setAttribute("aria-label", say().fold);
    return one;
  }
  /** Markdown links open through the mod's own permission, so a refused address can be copied. */
  function wireLinks(card, id) {
    card.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      const address = target && card.contains(target) ? target.getAttribute("href") : null;
      if (!address || !/^https?:\/\//i.test(address)) return;
      event.preventDefault();
      event.stopPropagation();
      void open(id, address);
    }, true);
    return card;
  }

  /** A kind of card nobody taught this mod: better none than half of it. */
  function strangeCard(d, page) {
    const card = el("article", "card strange");
    if (face.fold) { const top = el("div", "top"); top.append(el("span", "", who(d)), el("span", "space"), foldButton(d.id)); card.append(top); }
    card.append(md("h3", "", d.question), el("p", "why", say().newKind), button("primary small", say().openPage, () => open(d.id, page)));
    if (unopened.has(d.id)) card.append(addressBox(unopened.get(d.id)));
    return wireLinks(card, d.id);
  }

  /** Its choices may have changed since: a note whose place is gone goes to the words for the whole card. */
  function fit(d) {
    const { notes, words } = draft(d.id), places = new Set(d.review ? d.review.flatMap((item) => [item.id, ...item.options.map((o) => `${item.id}.${o.id}`)]) : d.options.map((o) => o.id));
    const lost = Object.keys(notes).filter((place) => !places.has(place));
    if (lost.length > 0) keep(d.id, { notes: Object.fromEntries(Object.entries(notes).filter(([place]) => places.has(place))), words: [words, ...lost.map((place) => notes[place])].filter((one) => one.trim() !== "").join("\n") });
  }
  /** A quiet button that opens a field for a note at one place of the card. `about`: the words of that place. `small`: only the pen, where there is little room. */
  function noteAt(d, place, about, small, changed) {
    const key = `${d.id} ${place}`, field = Object.assign(el("textarea", "note"), { id: `note-${d.id}-${place}`, rows: 1, value: draft(d.id).notes[place] ?? "", placeholder: say().noteHere });
    const name = el("span"), toggle = button(small ? "ghost square tiny pen" : "ghost tiny pen", null, () => { if (!field.hidden && field.value.trim() === "") return close(); opened.add(key); show(); field.focus(); });
    field.setAttribute("aria-label", say().noteFor(about));
    toggle.append(icon("pencil"), ...(small ? [] : [name]));
    const write = (text) => { const { [place]: _old, ...others } = draft(d.id).notes; keep(d.id, { notes: text === "" ? others : { ...others, [place]: text } }); };
    function show() {
      const has = field.value.trim() !== "";
      field.hidden = field.value === "" && !opened.has(key);
      toggle.classList.toggle("has", has);
      name.textContent = field.hidden ? say().addNote : has ? say().yourNote : say().noNote;
      if (small) toggle.title = name.textContent;
      toggle.setAttribute("aria-label", `${name.textContent}: ${about}`);
      toggle.setAttribute("aria-pressed", String(!field.hidden));
    }
    function close() { opened.delete(key); field.value = ""; write(""); show(); changed(); toggle.focus(); }
    field.oninput = () => { if (field.value !== "") opened.add(key); write(field.value); show(); changed(); };
    // Escape belongs to the field here. On the card it would take the choice back or fold it.
    field.onkeydown = (event) => { if (event.key !== "Escape") return; event.stopPropagation(); event.preventDefault(); if (field.value.trim() === "") close(); else toggle.focus(); };
    show();
    return [toggle, field];
  }

  function openCard(d) {
    fit(d);
    const card = el("article", "card"), top = el("div", "top");
    /** There is one button to send below. This says what it sends: an answer, or a question to the agent that keeps the card open. */
    let isAsking = false;
    const asking = Object.assign(button("ghost tiny", say().ask, () => { isAsking = !isAsking; choose({ option: null }); void t3.writingBox.focus(); }), { title: say().askHint });
    /** Its question, choices and field start over; what was typed comes back with "undo". */
    const finish = (text) => () => { finished.set(d.id, { decision: d, text, before: draft(d.id), kind: "answer" }); forget(d.id); menu = null; };
    // What was typed stays for the day the card comes back.
    const later = (until, text) => write("later", { id: d.id, wording: d.wording, until }, () => { finished.set(d.id, { decision: d, text, before: draft(d.id), kind: "later" }); cards.delete(d.id); menu = null; });
    const inCard = (selector) => cards.get(d.id)?.element.querySelector(selector);
    const toggleDays = () => { menu = menu === d.id ? null : d.id; notify(); inCard(menu ? ".days button" : "[aria-expanded]")?.focus(); };
    const dayButtons = (due, pick) => postponements(due).map(([name, until]) => { const one = button("small", name, () => pick(until)); one.append(el("span", "", short(until))); return one; });

    /** What was chosen, then how many notes, then the words. */
    const summary = (chosen, words) => { const count = Object.keys(noted(d.id)).length; return [chosen, count > 0 && say().notes(count), words.trim()].filter(Boolean).join(", "); };
    if (d.urgent) top.append(el("span", "soon", say().urgent));
    if (d.due) top.append(el("span", day(d.due) - Date.now() < 3 * DAY ? "soon" : "", short(d.due)));
    const from = d.talk
      ? Object.assign(button("link from", who(d), async () => {
          const thread = await t3.call("thread", { id: d.id }).catch(() => null);
          if (thread) try { return await t3.threads.open(thread); } catch { /* not in this window's list */ }
          problems.set(d.id, say().threadGone);
          notify();
        }), { title: say().openThread(d.worker || d.agent) })
      : el("span", "", who(d));
    if (d.talk) from.setAttribute("role", "link");
    top.append(from, ...(d.place ? [el("span", "place", d.place)] : []), el("span", "space"));
    if (!d.step) { // a step has its own row for this
      const toggle = button("ghost tiny postpone-toggle", say().postpone, toggleDays);
      toggle.setAttribute("aria-expanded", menu === d.id);
      if (!face.field) top.append(asking);
      top.append(toggle);
    }
    const closeToggle = button("ghost tiny close-toggle", say().dismiss, () => {
      const opening = closing !== d.id;
      closing = opening ? d.id : null; closingWhy = ""; menu = null;
      notify();
      inCard(opening ? ".close-confirm .close-cancel" : ".close-toggle")?.focus();
    });
    closeToggle.title = say().dismissTitle;
    closeToggle.setAttribute("aria-expanded", String(closing === d.id));
    closeToggle.setAttribute("aria-controls", `${idPrefix}dismiss-${d.id}`);
    top.append(closeToggle);
    if (face.fold) top.append(foldButton(d.id));
    card.append(top);
    if (!d.step && menu === d.id) {
      const days = el("div", "days");
      days.append(...dayButtons(undefined, (until) => later(until, say().postponed(short(until)))));
      card.append(days);
    }
    const question = md("h3", "", d.question);
    question.id = `${idPrefix}question-${d.id}`;
    // Its row folded it open by the question, so the question folds it again. Marking its words doesn't.
    if (face.fold) question.onclick = () => { if (String(getSelection()) === "") face.fold(d.id); };
    card.setAttribute("aria-labelledby", question.id);
    card.append(question, md("div", "why", d.why));
    if (closing === d.id) card.append(closeConfirm(d));
    if (d.changed) card.append(md("div", "why", say().again(d.changed)));
    if (d.files.length > 0) {
      const files = el("div", "files");
      files.append(...d.files.map((name, file) => { const one = button("small", name, () => open(d.id, `${d.page}file/${d.id}/${file}`)); one.setAttribute("role", "link"); return one; }));
      card.append(files);
    }
    for (let i = 0; i < d.images; i++) card.append(picture(d.id, String(i), say().picture(i + 1)));
    if (visualsStore && Array.isArray(d.html)) for (const h of d.html) card.append(visualFigure(h));

    const options = el("div", "options");
    /** The key that picks it, where keys do. */
    const numbered = (n) => { const key = el("kbd", "", String(n)); key.setAttribute("aria-hidden", "true"); return key; };
    options.setAttribute("role", "group");
    options.setAttribute("aria-labelledby", question.id);
    /** `face.roomy` (the window): a card to pick, with its key first. Else the row of T3 Code's own question. */
    const toPick = (id, words, more, picked) => {
      const text = el("span", "text"), key = numbered(options.querySelectorAll(".answer").length + 1), one = button(`answer ${face.roomy ? "choice" : "option"}`, null, picked);
      if (id) one.dataset.id = id;
      text.append(...words);
      if (face.roomy) { const head = el("span"); head.append(key, text); one.append(...more.filter((part) => part.matches("img")), head, ...more.filter((part) => !part.matches("img"))); }
      else { text.append(...more); one.append(el("i", "radio"), text, key); }
      return one;
    };
    const withNote = (one, parts, small) => { const box = el("div", small ? "noted small" : "noted"); box.append(one, ...parts); return box; };
    const optionVisuals = [];
    for (const o of d.options) {
      const words = [mdInto(el("span", "label"), (d.step && say().step[o.id]) || o.label, { inline: true })], more = [];
      if (o.id === d.recommended) words.push(el("span", "badge recommended", say().recommended));
      words.push(el("span", "again", say().pressAgain));
      if (o.detail) more.push(md("small", "detail", o.detail));
      if (o.image) more.push(picture(d.id, `option/${o.id}`, "", o.label));
      // Pressing the chosen one again sends it, with the note if there is one.
      const one = toPick(o.id, words, more, () => { if (draft(d.id).option === o.id) return face.field ? send.click() : void t3.writingBox.send(); isAsking = false; choose({ option: o.id }); });
      options.append(d.takesNotes ? withNote(one, noteAt(d, o.id, (d.step && say().step[o.id]) || o.label, face.tight, () => choose({})), face.tight) : one);
      if (visualsStore && o.html) { const wrap = el("div", "opt-vis"); wrap.append(mdInto(el("div", "opt-name"), o.label, { inline: true }), visualFigure(o.html, o.label)); optionVisuals.push(wrap); }
    }
    if (d.step) {
      const own = toPick(null, [el("span", "label", say().onDay)], [el("small", "detail", say().onDayDetail)], toggleDays);
      own.setAttribute("aria-expanded", menu === d.id);
      options.append(own);
      if (menu === d.id) {
        const days = el("div", "days"), pick = (until) => later(until, say().promised(short(until)));
        const other = el("label", "", say().otherDay), date = Object.assign(el("input", "small"), { type: "date", min: iso(new Date(Date.now() + DAY)) }), go = button("primary small", say().ok, () => pick(date.value));
        go.hidden = true;
        date.oninput = () => { go.hidden = !date.value || !date.checkValidity(); };
        other.append(date);
        days.append(...dayButtons(d.due, pick), other, go);
        options.append(days);
      }
    }
    if (options.children.length > 0) card.append(options);
    if (optionVisuals.length > 0) { const grid = el("div", "option-visuals"); grid.append(...optionVisuals); card.append(grid); }

    /** One row per choice the agent made: its own is selected, the reader changes what they dislike. */
    const shown = [];
    for (const item of d.review ?? []) {
      const row = el("div", "item"), choices = el("div", "cards"), fields = [], name = md("div", "asked", item.question);
      name.id = `${idPrefix}item-${d.id}-${item.id}`;
      name.append(el("span", "changed", say().changed));
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-labelledby", name.id);
      for (const o of item.options) {
        const choice = button("choice", null, () => {
          const { [item.id]: _old, ...rest } = draft(d.id).picks;
          choose({ picks: o.id === item.recommended ? rest : { ...rest, [item.id]: o.id } });
        });
        choice.dataset.id = o.id;
        if (o.image) choice.append(picture(d.id, `item/${item.id}/${o.id}`, "", `${item.question} ${o.label}`));
        choice.append(mdInto(el("span", "label"), o.label, { inline: true }));
        if (o.detail) choice.append(md("small", "detail", o.detail));
        if (!d.takesNotes) { choices.append(choice); continue; }
        const [toggle, field] = noteAt(d, `${item.id}.${o.id}`, `${item.question} ${o.label}`, true, () => choose({})), label = el("label", "note-for");
        choices.append(withNote(choice, [toggle], true));
        label.append(mdInto(el("span"), o.label, { inline: true }), field);
        fields.push(label);
      }
      shown.push(() => {
        const picked = draft(d.id).picks[item.id] ?? item.recommended;
        for (const choice of choices.querySelectorAll(".choice")) choice.setAttribute("aria-pressed", String(choice.dataset.id === picked));
        row.classList.toggle("other", picked !== item.recommended);
      });
      row.append(name, choices, ...fields, ...(d.takesNotes ? noteAt(d, item.id, item.question, false, () => choose({})) : []));
      if (visualsStore && item.html) row.append(visualFigure(item.html));
      card.append(row);
    }

    for (const line of d.thread) card.append(md("div", `line ${line.from}`, line.text));
    if (d.thread.at(-1)?.from === "user") card.append(el("div", "why", `${who(d)}: ${stageText(d.progress)}. ${say().replyHere}`));

    const words = Object.assign(el("textarea", "words"), { id: `${idPrefix}words-${d.id}`, rows: 1, value: draft(d.id).words, placeholder: d.options.length > 0 || d.review ? say().note : say().write });
    words.setAttribute("aria-label", words.placeholder);
    // T3 Code keeps the text of fields while this page is closed. This one carries the choices along.
    const kept = Object.assign(el("input"), { id: `${idPrefix}choices-${d.id}`, hidden: true });
    const note = () => { const { option, picks } = draft(d.id); kept.value = option || Object.keys(picks).length > 0 ? JSON.stringify({ option, picks }) : ""; };
    kept.oninput = (event) => {
      if (event.detail === "own") return;
      try {
        const { option, picks } = JSON.parse(kept.value);
        const still = Object.entries(picks).filter(([item, id]) => d.review?.find((one) => one.id === item)?.options.some((o) => o.id === id));
        keep(d.id, { option: d.options.some((o) => o.id === option) ? option : null, picks: Object.fromEntries(still) });
      } catch { return; }
      check();
    };
    function choose(change) { keep(d.id, change); check(); kept.dispatchEvent(new CustomEvent("input", { bubbles: true, detail: "own" })); }

    const ask = Object.assign(button("ghost small", say().ask, () => write("ask", { id: d.id, wording: d.wording, text: words.value }, () => { keep(d.id, { words: "" }); cards.delete(d.id); })), { title: say().askHint });
    const submit = (text) => {
      const { option, picks } = draft(d.id), note = text.trim(), changes = Object.keys(picks).length, chosen = d.options.find((o) => o.id === option), notes = d.takesNotes ? { notes: noted(d.id) } : {};
      if (d.review) return write("answer", { id: d.id, wording: d.wording, option: null, words: text, picks, ...notes }, finish(summary(changes > 0 ? say().changes(changes) : say().allAsIs, note)));
      return write("answer", { id: d.id, wording: d.wording, option: chosen?.id ?? null, words: text, ...notes }, finish(summary(chosen && ((d.step && say().step[chosen.id]) || chosen.label), note)));
    };
    const send = Object.assign(button(d.review ? "primary small whole" : "primary square small send", "", () => void submit(words.value)), { title: say().sendHint });
    if (!d.review) { send.append(icon("arrow-up")); send.setAttribute("aria-label", say().send); }
    function check() {
      const { option, picks } = draft(d.id), hasWords = words.value.trim() !== "", changes = Object.keys(picks).length, count = Object.keys(noted(d.id)).length;
      for (const one of options.querySelectorAll(".answer")) if (one.dataset.id) one.setAttribute("aria-pressed", String(one.dataset.id === option));
      for (const show of shown) show();
      if (d.review) send.textContent = changes + count > 0 ? say().sendChanges(changes, count) : say().allAsIs;
      send.disabled = !d.review && !option && !hasWords && count === 0;
      ask.hidden = !hasWords;
      asking.setAttribute("aria-pressed", String(isAsking));
      note();
    }
    words.oninput = () => { keep(d.id, { words: words.value }); check(); };
    card.onkeydown = (event) => {
      if (event.key.toLowerCase() === "z" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.target.closest("textarea, input")) enlarge(pictureAt(event.target, card));
      if (event.key === "Enter" && event.metaKey && !send.disabled) { event.preventDefault(); send.click(); }
      if (event.key === "Escape") {
        if (closing === d.id) { closing = null; closingWhy = ""; notify(); cards.get(d.id)?.element.querySelector(".close-toggle")?.focus(); }
        else if (menu === d.id) toggleDays();
        else if (draft(d.id).option !== null) choose({ option: null });
        else face.fold?.(d.id);
      }
    };
    check();
    const box = el("div", "box");
    if (face.field) {
      box.append(kept, words, ask, ...(d.review ? [] : [send]));
      card.append(box);
      if (d.review) card.append(send);
    } else {
      card.append(kept);
      answers.set(card, {
        ready: () => !isAsking && (Boolean(d.review) || draft(d.id).option !== null || Object.keys(noted(d.id)).length > 0),
        choices: Math.min(9, d.options.length),
        choose: (i) => options.querySelectorAll(".answer")[i]?.click(),
        send: (text) => (isAsking ? write("ask", { id: d.id, wording: d.wording, text }, () => { cards.delete(d.id); }) : submit(text)),
        problem: () => problems.get(d.id),
      });
    }
    if (unopened.has(d.id)) card.append(addressBox(unopened.get(d.id)));
    if (problems.has(d.id)) { const problem = el("p", "notice error problem", problems.get(d.id)); problem.setAttribute("role", "alert"); card.append(problem); }
    return wireLinks(card, d.id);
  }

  /** A card whose fields are not as they should be must not take the others away. */
  function wholeCard(d, page, more) {
    try { if (unknownIn(d).length === 0) return openCard({ ...d, page, ...more }); } catch (error) { console.error(`The card ${d.id} can't be drawn:`, error); }
    return strangeCard(d, page);
  }

  /** The card of one decision: the one on screen, unless something about it changed. */
  function cardOf(d, { answered, page, notes = false }, place = "") {
    const end = finished.get(d.id), old = cards.get(d.id);
    const from = JSON.stringify([end?.text, end ? answered[d.id] : d, menu === d.id, closing === d.id, problems.get(d.id), unopened.get(d.id), iso(new Date()), say().locale, face.field, face.tight, notes, place]);
    if (old?.from === from) return old.element;
    const before = old?.element.contains(document.activeElement) && document.activeElement.matches("textarea") ? document.activeElement : null, typing = before && [before.selectionStart, before.selectionEnd];
    const element = end ? finishedCard(end, answered[d.id]) : wholeCard(d, `${page}/`, { takesNotes: notes, place }), words = before && [...element.querySelectorAll("textarea")].find((one) => one.id === before.id);
    cards.set(d.id, { element, from });
    if (typing && words) queueMicrotask(() => { words.focus({ preventScroll: true }); words.setSelectionRange(...typing); });
    return element;
  }
  /** Open again, here or elsewhere; settled answers and postponements leave; stale drafts go. */
  function reopened(decisions, answered = null, postponed = null, lost = false) {
    if (lost) return false;
    const openIds = new Set(decisions.map((d) => d.id));
    let changed = false;
    for (const id of openIds) if (finished.delete(id)) { cards.delete(id); changed = true; }
    if (answered) {
      for (const [id, entry] of [...finished]) {
        if (openIds.has(id)) continue;
        if (entry.kind === "later") {
          if ((postponed && !(id in postponed)) || id in answered) { finished.delete(id); cards.delete(id); changed = true; }
        } else {
          const stage = answered[id];
          if (stage === undefined || stage === "applied") { finished.delete(id); cards.delete(id); changed = true; }
        }
      }
    }
    const keep = new Set([...openIds, ...finished.keys()]);
    if (writingFor) keep.add(writingFor);
    for (const id of [...drafts.keys()]) if (!keep.has(id)) { drafts.delete(id); changed = true; }
    for (const key of [...opened]) {
      const id = key.slice(0, key.indexOf(" "));
      if (!keep.has(id)) { opened.delete(key); changed = true; }
    }
    if (changed) persistSoon();
    return changed;
  }

  /** Leaves elements that stay where they are: one that is moved loses the focus. */
  function put(parent, elements) {
    const active = document.activeElement, refocusId = active instanceof HTMLTextAreaElement && active.classList.contains("words") && parent.contains(active) ? active.id : null;
    for (const old of [...parent.children]) if (!elements.includes(old)) old.remove();
    elements.forEach((element, i) => { if (parent.children[i] !== element) parent.insertBefore(element, parent.children[i] ?? null); });
      if (refocusId) { const next = document.getElementById(refocusId); if (next instanceof HTMLTextAreaElement && next !== active && next.isConnected) { next.focus({ preventScroll: true }); const end = next.value.length; next.setSelectionRange(end, end); } }
  }

  return { cardOf, face, onChange, put, reopened, finishedOnes, inOrder, placeIn, isBegun, answerOf, enlarge, pictureAt, who, isWriting: (id) => writingFor === id, say, icon, button, el, day, short, stageText, mdInto };
}

const defaultView = makeView({ io: globalThis.t3 ?? null, visualsStore: null });
export const { cardOf, face, finishedOnes, inOrder, isBegun, answerOf, onChange, pictureAt, placeIn, put, reopened, short, stageText, enlarge, who, isWriting } = defaultView;
export { el, icon, button, day };
export { say } from "./words.js";
