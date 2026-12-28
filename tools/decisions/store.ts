// The decisions themselves: one JSON file each, in the inbox of the superagent they belong to: agents/<agent>/decisions/.
// No packages here, because the stop hook runs this file on every turn.
import { Database } from "bun:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Reference to an HTML attachment rendered by T3 Code's own HtmlRenderFrame. The HTML body is never inline. */
export type HtmlVisual = { attachmentId: string; title: string; height: number; caption: string };

export type Option = { id: string; label: string; detail?: string; /** What this option looks like. */ image?: string; html?: HtmlVisual };
/** One choice an agent made for the user and asks them to look over. */
export type Item = { id: string; question: string; options: Option[]; recommended: string; html?: HtmlVisual };
export type Line = { from: "user" | "agent"; text: string; when: string };
/** Where the agent that asked can be reached. Only the runtime looks into the address. */
export type Asker = { runtime: string; address: Record<string, string> };
/** `picture`: a key of `picturesOf`. `x` and `y`: per cent from the left and from the top. */
export type Spot = { picture: string; x: number; y: number; text: string };
export type Decision = {
  id: string;
  agent: string;
  task: string;
  question: string;
  why: string;
  /** Empty: only the user knows the answer, so it is free text. */
  options: Option[];
  recommended: string | null;
  /** Many small choices on one card: what was chosen is selected already, the user changes what they dislike. */
  review?: Item[];
  /** Why the superagent asks this itself although a worker has the task. */
  mine?: string;
  /** Something only the user can do, not a choice. */
  step?: true;
  urgent?: true;
  due?: string;
  images?: string[];
  /** HTML visuals rendered by T3 Code's own HtmlRenderFrame in T3. The phone page shows caption and static link. */
  html?: HtmlVisual[];
  /** Documents the page can open. */
  files?: string[];
  /** Made by the page's server, not by an agent: it belongs to no task. */
  machine?: true;
  asked: string;
  /** The same day with its time, so that several cards of one agent stand in its order. Older cards have only the day. */
  at?: string;
  /** Missing: the superagent itself. */
  asker?: Asker;
  /** An earlier decision this one asks again, and what changed since. */
  again?: { id: string; changed: string };
  thread?: Line[];
  later?: { until: string; when: string; /** What the user had answered: a promise. */ words?: string; notes?: Record<string, string>; spots?: Spot[] };
  answer?: { option: string | null; words: string; via: "chat" | "screen"; when: string; /** In a review, only what the user changed: item → option. */ picks?: Record<string, string>; /** What the user wrote under an option or a question: see `places`. */ notes?: Record<string, string>; /** What the user wrote on a spot of a picture. */ spots?: Spot[] };
  /** The user took back an answer the agent knew already. */
  takenBack?: string;
  /** How far the agent has been told, and whether that was the superagent. */
  heard?: { until: string; boss: boolean };
  applied?: { result: string; when: string };
  withdrawn?: { reason: string; when: string };
  /** The user closed the card without answering; nothing is sent to any agent. */
  dismissed?: { when: string; why?: string };
  /**
   * This agent waits for the same as the card named here. The user sees only that card; this record carries the answer to
   * this agent, which carries it out for itself. Its question and options are a copy, so it can stand alone at any time.
   */
  joins?: { id: string; why: string };
  /** The withdrawn card whose place this one took. */
  was?: string;
};
const text = (x: unknown): x is string => typeof x === "string";
const isList = (x: unknown, each: (one: any) => boolean) => Array.isArray(x) && x.every((one) => one !== null && each(one));
const isPercent = (x: unknown) => typeof x === "number" && x >= 0 && x <= 100;
const isTexts = (x: unknown) => x === undefined || (typeof x === "object" && x !== null && !Array.isArray(x) && Object.values(x).every(text));
export const WORKFLOW_PART = /^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/;
export const isWorkflowPart = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200 && !x.includes("\n") && WORKFLOW_PART.test(x);
const isWorkflowAddress = (x: unknown): x is { run: string; wait: string } => {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false;
  const keys = Object.keys(x);
  return keys.length === 2 && keys.includes("run") && keys.includes("wait") && isWorkflowPart((x as Record<string, unknown>).run) && isWorkflowPart((x as Record<string, unknown>).wait);
};
export const HTML_VISUAL_LIMITS = { card: 4, reviewItems: 8, title: 200, caption: 200, minHeight: 80, maxHeight: 2000 } as const;
export const HTML_ATTACHMENT_RE = /^decision-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-html$/;
/** T3's attachments folder (override in tests with DECISIONS_T3_ATTACHMENTS_DIR). */
export function t3AttachmentsDir(): string {
  return process.env.DECISIONS_T3_ATTACHMENTS_DIR || path.join(os.homedir(), ".t3", "userdata", "attachments");
}
const isHtmlVisual = (x: unknown): x is HtmlVisual => {
  if (x === null || typeof x !== "object" || Array.isArray(x)) return false;
  const v = x as HtmlVisual;
  return Object.keys(x).every((k) => ["attachmentId", "title", "height", "caption"].includes(k))
    && text(v.attachmentId) && HTML_ATTACHMENT_RE.test(v.attachmentId)
    && text(v.title) && v.title.trim().length > 0 && v.title.length <= HTML_VISUAL_LIMITS.title
    && text(v.caption) && v.caption.trim().length > 0 && v.caption.length <= HTML_VISUAL_LIMITS.caption
    && typeof v.height === "number" && Number.isInteger(v.height) && v.height >= HTML_VISUAL_LIMITS.minHeight && v.height <= HTML_VISUAL_LIMITS.maxHeight;
};
export { isHtmlVisual };
const isOption = (o: Option) => o !== null && typeof o === "object" && text(o.id) && text(o.label) && [o.detail, o.image].every((x) => x === undefined || text(x)) && (o.html === undefined || isHtmlVisual(o.html));

/** The page and the plugin work through these fields without looking, so a card written by hand is checked here. */
function wrongPart(d: Decision): string | undefined {
  const parts: Record<string, boolean> = {
    question: text(d.question), task: text(d.task), asked: text(d.asked),
    options: isList(d.options, isOption),
    review: d.review === undefined || isList(d.review, (i: Item) => i !== null && text(i.id) && text(i.question) && (i.html === undefined || isHtmlVisual(i.html)) && isList(i.options, isOption)),
    images: d.images === undefined || isList(d.images, text),
    html: d.html === undefined || isList(d.html, isHtmlVisual),
    files: d.files === undefined || isList(d.files, text),
    thread: d.thread === undefined || isList(d.thread, (l: Line) => text(l.from) && text(l.text) && text(l.when)),
    due: d.due === undefined || text(d.due),
    at: d.at === undefined || text(d.at),
    answer: d.answer === undefined || (d.answer !== null && text(d.answer.words) && text(d.answer.when) && isTexts(d.answer.picks) && isTexts(d.answer.notes) && (d.answer.spots === undefined || isList(d.answer.spots, (s) => text(s.picture) && text(s.text) && isPercent(s.x) && isPercent(s.y)))),
    joins: d.joins === undefined || (d.joins !== null && text(d.joins.id) && text(d.joins.why)),
    dismissed: d.dismissed === undefined || (d.dismissed !== null && text(d.dismissed.when) && (d.dismissed.why === undefined || text(d.dismissed.why))),
    was: d.was === undefined || text(d.was),
    asker: d.asker === undefined || (d.asker !== null && text(d.asker.runtime) && typeof d.asker.address === "object" && d.asker.address !== null && (d.asker.runtime !== "t3workflow" || isWorkflowAddress(d.asker.address))),
  };
  return Object.keys(parts).find((name) => !parts[name]);
}

export type State = "open" | "later" | "answered" | "applied" | "withdrawn" | "dismissed";

/** A refusal says what is wrong and what would pass. */
export class Refused extends Error {
  constructor(message: string, readonly ways: string[] = []) { super(message); }
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const STEP: Option[] = [{ id: "done", label: "Yaptım" }, { id: "not-needed", label: "Gerek yok / zaten oldu" }, { id: "wont", label: "Yapmayacağım" }];
const PATIENCE = 2 * 3600_000; // how long an answer may lie with a worker before its superagent hears of it
/** What the page can show. Anything else has to be converted first. */
export const DOCUMENT = /\.(pdf|md|txt|html?|csv|png|jpe?g|webp|gif|docx|xlsx|pptx)$/i;
const PROMISE = /(?<!\p{L})(yarın|öbür gün|haftaya|sonra|akşam|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|tomorrow|later|tonight|next week)(?!\p{L})/iu;
/** What a card must not say, because the user reads it on the phone and without the chat. */
function unreadable(text: string, hasFile: boolean): string | undefined {
  if (/(?<!\p{L})(link|bağlantı|metin|metn|liste|ayrıntı|detay|resim|dosya|plan)\p{L}*(\s+\p{L}+)?\s+sohbette(?!\p{L})|\b(links?|text|details?|list|files?|pictures?)\s+(is|are)\s+in\s+the\s+chat\b/iu.test(text)) return "it points to the chat; put the link or the text into --why, or a longer text into a --file";
  if (/\blocalhost\b|127\.0\.0\.1|file:\/\//i.test(text)) return "localhost and file: links don't open on the phone; give the document with --file or a picture with --image";
  const paths = text.replace(/https?:\/\/\S+/g, "").match(/[^\s"'(]+\/[^\s"')]+\.(pdf|docx?|xlsx|pptx|md|html?)(?![\p{L}\d])/iu);
  return paths && !hasFile ? `the user cannot open ${paths[0]} from its path; give it with --file` : undefined;
}
export const LIMITS = { question: 140, why: 400, label: 60, detail: 160 };

export function today(at = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

function realDate(text: string): boolean {
  const [y, m, d] = text.split("-").map(Number);
  return /^\d{4}-\d\d-\d\d$/.test(text) && today(new Date(y!, m! - 1, d!)) === text;
}

/** Derived, never stored. A postponed decision is open again on its day. */
export function stateOf(d: Decision, day = today()): State {
  if (d.withdrawn) return "withdrawn";
  if (d.dismissed) return "dismissed";
  if (d.applied) return "applied";
  if (d.answer) return "answered";
  return d.later && d.later.until > day ? "later" : "open";
}

/** What everybody who waits for one card has in common. */
const shared = ({ question, why, options, recommended, step, urgent, due, images, files, html }: Decision) => ({ question, why, options, recommended, step, urgent, due, images, files, html });

const slugOf = (title: string) => title.split(":")[0]!.trim();

/** The card the user sees for this one: the one it joined, unless that is over or was answered without it, by older code. */
export function cardOf(d: Decision, all: Decision[]): Decision {
  const card = d.joins && all.find((x) => x.id === d.joins!.id);
  return card && (waits(card) || (stateOf(card) === "answered" && !waits(d))) ? card : d;
}
/** The agents that joined a card and still wait for it or for its answer. */
export const joinedTo = (id: string, all: Decision[]) => all.filter((d) => d.joins?.id === id && !d.withdrawn && !d.dismissed);
const waits = (d: Decision) => ["open", "later"].includes(stateOf(d));

/** The user wrote last, so the agent owes an answer. */
export const owesReply = (d: Decision) => d.thread?.at(-1)?.from === "user";

/** When the newest thing happened that the asker was not told, or null. */
export function unheard(d: Decision): string | null {
  if (d.applied || d.withdrawn || d.dismissed) return null;
  const newest = [d.answer?.when, owesReply(d) ? d.thread!.at(-1)!.when : undefined, d.answer ? undefined : d.takenBack].filter((x): x is string => Boolean(x)).sort().at(-1);
  return newest && newest > (d.heard?.until ?? "") ? newest : null;
}

/** Where the user can write a note: "<option>" on a normal card; "<item>" (the question) and "<item>.<option>" in a review. */
function places(d: Decision): Map<string, string> {
  const { option, picks } = d.answer ?? {}, chosen = (yes: boolean) => (yes ? "chosen" : "not chosen");
  if (!d.review) return new Map(d.options.map((o) => [o.id, `option "${o.label}" (${chosen(o.id === option)})`]));
  return new Map(d.review.flatMap((i): [string, string][] => [
    [i.id, `question "${i.question}"`],
    ...i.options.map((o): [string, string] => [`${i.id}.${o.id}`, `question "${i.question}", option "${o.label}" (${chosen(o.id === (picks?.[i.id] ?? i.recommended))})`]),
  ]));
}
/** The pictures of a card, by the end of their address on the page: "0", "option/<option>", "item/<item>/<option>". */
export function picturesOf(d: Decision): Map<string, { file: string; words: string }> {
  const at = places(d), under = (place: string) => `the picture of ${at.get(place)}`;
  return new Map([
    ...(d.images ?? []).map((file, i) => [String(i), { file, words: `picture ${i + 1} of the card` }] as const),
    ...d.options.flatMap((o) => (o.image ? [[`option/${o.id}`, { file: o.image, words: under(o.id) }] as const] : [])),
    ...(d.review ?? []).flatMap((i) => i.options.flatMap((o) => (o.image ? [[`item/${i.id}/${o.id}`, { file: o.image, words: under(`${i.id}.${o.id}`) }] as const] : []))),
  ]);
}
/** The user's notes, each with the words of the card it stands under. Those on a picture say where, and are numbered as in its marked copy. */
export function notesOf(d: Decision): string[] {
  const at = places(d), order = [...at.keys()], given = Object.entries(d.answer?.notes ?? {}), pictures = picturesOf(d), spots = d.answer?.spots ?? [];
  return [
    ...given.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([key, note]) => `${at.get(key) ?? key}: "${note}"`),
    ...[...new Set(spots.map((s) => s.picture))].flatMap((name) => spots.filter((s) => s.picture === name)
      .map((s, i) => `${pictures.get(name)?.words ?? name}, spot ${i + 1} (${Math.round(s.x)}% from the left, ${Math.round(s.y)}% from the top): "${s.text}"`)),
  ];
}

const reviewed = (d: Decision) => {
  const picks = Object.entries(d.answer?.picks ?? {}).map(([item, option]) => {
    const i = d.review!.find((x) => x.id === item);
    return `${i?.question ?? item} → ${i?.options.find((o) => o.id === option)?.label ?? option} [${item}=${option}]`;
  });
  return picks.length ? `changed ${picks.length} of ${d.review!.length}: ${picks.join("; ")}; the rest as chosen` : d.answer?.words ? "nothing changed by button, see the words" : d.answer?.notes || d.answer?.spots ? "nothing changed by button, see the notes" : "all as chosen";
};
/** The pick and the words for the whole card, without the notes. */
export const pickText = (d: Decision) =>
  d.answer && d.review ? [reviewed(d), d.answer.words && `"${d.answer.words}"`].filter(Boolean).join(": ")
  : d.answer ? [d.options.find((o) => o.id === d.answer!.option)?.label, d.answer.words && `"${d.answer.words}"`].filter(Boolean).join(": ") : "";
/** The whole answer in one line. Notes come first: "almost this, but ..." can turn a pick around. */
export const answerText = (d: Decision) => {
  const notes = notesOf(d);
  return notes.length ? `${notes.length} ${notes.length === 1 ? "NOTE" : "NOTES"} on ${notes.join("; on ")} | ${pickText(d) || "no option chosen"}` : pickText(d);
};

export class Store {
  constructor(readonly home = process.env.DECISIONS_HOME ?? path.resolve(import.meta.dir, "../.."), private patience = 5000) {}

  private held = false;
  /**
   * Nobody else writes to the inboxes while `work` runs, so what it read is still true when it writes. One lock for all
   * cards: a write takes a millisecond, and `ask` has to compare with the others. SQLite is used only for its lock, which
   * the system frees when a process dies. `hooks/home.py` takes the same one while git swaps files.
   */
  locked<T>(work: () => T): T {
    if (this.held) return work();
    const lock = new Database(path.join(this.home, "agents", ".decisions.lock"), { create: true });
    try {
      lock.run(`PRAGMA busy_timeout = ${this.patience}`);
      try { lock.run("BEGIN IMMEDIATE"); } catch (error) {
        if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
        throw new Refused(`Karar kutusu ${this.patience / 1000} saniyedir meşgul, hiçbir şey kaydedilmedi / the inbox is busy, nothing was saved`, ["Try again. If it stays busy, a stopped process holds agents/.decisions.lock (`lsof` names it)"]);
      }
      this.held = true;
      return work();
    } finally { this.held = false; lock.close(); }
  }

  private file(d: Decision) { return path.join(this.home, "agents", d.agent, "decisions", `${d.id}.json`); }

  agents(): string[] {
    const folder = path.join(this.home, "agents");
    return fs.readdirSync(folder).filter((n) => fs.existsSync(path.join(folder, n, "role.md"))).sort();
  }

  needAgent(agent: string) {
    if (!this.agents().includes(agent)) throw new Refused(`No agent called '${agent}'`, [`Use one of: ${this.agents().join(", ")}`]);
  }

  private threads(agent: string): { active?: { id: string } | null; retired?: string[]; workers?: Record<string, { task: string }>; settled?: Record<string, { task: string }> } {
    const file = path.join(this.home, "agents", agent, "threads.json");
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  }

  /** Where a superagent can be reached right now. */
  boss(agent: string): Asker | null {
    const id = this.threads(agent).active?.id;
    return id?.startsWith("t3:") ? { runtime: "t3code", address: { thread: id.slice(3) } } : null;
  }

  /** Who asked, when it was not the superagent itself: usually one of its workers. */
  askedByOther(d: Decision): Asker | null {
    if (!d.asker) return null;
    if (d.asker.runtime === "t3workflow") return d.asker;
    const { active, retired = [] } = this.threads(d.agent), id = `t3:${d.asker.address.thread}`;
    return d.asker.runtime === "t3code" && (active?.id === id || retired.includes(id)) ? null : d.asker;
  }

  /** Who a T3 thread is: a superagent, a worker, or neither. */
  threadRole(thread = process.env.T3CODE_THREAD_ID): { agent?: string; workerOf?: string; work?: string } {
    if (!thread) return {};
    for (const agent of this.agents()) {
      const data = this.threads(agent);
      if (data.active?.id === `t3:${thread}`) return { agent };
      const worker = data.workers?.[thread] ?? data.settled?.[thread]; // a settled one can be woken again
      if (worker) return { workerOf: agent, work: worker.task };
    }
    return {};
  }

  /** The part of a backlog that belongs to a task. */
  private entry(agent: string, task: string): string {
    const file = path.join(this.home, "agents", agent, "backlog.md");
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    return text.split(/^## /m).find((part) => part.split("\n", 1)[0]!.trim() === task) ?? "";
  }

  /** The open workers of a task: named after it, or with their thread in its backlog entry. */
  workersOn(agent: string, task: string): { thread: string; work: string }[] {
    const entry = this.entry(agent, task);
    return Object.entries(this.threads(agent).workers ?? {})
      .filter(([thread, { task: work }]) => slugOf(work) === task || entry.includes(thread)).map(([thread, { task: work }]) => ({ thread, work }));
  }

  /** The backlog task a worker belongs to. */
  taskOf(agent: string, thread: string): string | undefined {
    const slug = slugOf(this.threadRole(thread).work ?? ""), tasks = [...this.tasks(agent).keys()];
    return tasks.find((t) => t === slug) ?? tasks.find((t) => this.entry(agent, t).includes(thread));
  }

  /** Task slug → whether its status is "waiting for user". */
  tasks(agent: string): Map<string, boolean> {
    const file = path.join(this.home, "agents", agent, "backlog.md");
    const tasks = new Map<string, boolean>();
    let task = "";
    for (const line of fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : []) {
      const heading = line.match(/^##\s+(\S+)\s*$/);
      if (line.startsWith("## ")) task = heading?.[1] && SLUG.test(heading[1]) ? heading[1] : "";
      if (task && !tasks.has(task)) tasks.set(task, false);
      if (task && /^- status:\s*waiting for user\b/i.test(line)) tasks.set(task, true);
    }
    return tasks;
  }

  /** One unreadable or half right file must not hide the others. */
  read(): { decisions: Decision[]; broken: string[] } {
    const decisions: Decision[] = [], broken: string[] = [];
    for (const agent of this.agents()) {
      const inbox = `agents/${agent}/decisions`, folder = path.join(this.home, inbox);
      for (const name of fs.existsSync(folder) ? fs.readdirSync(folder).sort() : []) {
        if (!name.endsWith(".json")) continue;
        try {
          const d = JSON.parse(fs.readFileSync(path.join(folder, name), "utf8")) as Decision;
          if (d.id !== name.slice(0, -5) || d.agent !== agent || !d.task || !d.question || !Array.isArray(d.options)) throw new Error("fields are missing, or id and agent don't match the place of the file");
          const wrong = wrongPart(d);
          if (wrong) throw new Error(`'${wrong}' is not what it should be`);
          // Older step cards get today's buttons too.
          if (d.step) d.options = STEP.map((o) => d.options.find((x) => x.id === o.id && x.image) ?? o);
          decisions.push(d);
        } catch (error) {
          broken.push(`${inbox}/${name}: ${(error as Error).message}`);
        }
      }
    }
    const day = today();
    const rank = (d: Decision) => (d.urgent ? 0 : d.due && d.due <= day ? 1 : 2);
    decisions.sort((a, b) => rank(a) - rank(b) || (a.due ?? "9").localeCompare(b.due ?? "9") || (a.at ?? a.asked).localeCompare(b.at ?? b.asked));
    return { decisions, broken };
  }

  get(id: string): Decision {
    const found = this.read().decisions.find((d) => d.id === id);
    if (!found) throw new Refused(`No decision called '${id}'`, ["Run `list --all` to see every id"]);
    return found;
  }

  /** Told about every file this store writes. */
  onWrite?: (file: string) => void;

  private write(d: Decision, isNew = false) {
    const file = this.file(d);
    this.onWrite?.(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const text = `${JSON.stringify(d, null, 2)}\n`;
    if (isNew && fs.existsSync(file)) throw new Refused(`${file} exists already, but cannot be read`);
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, text);
    fs.renameSync(temp, file);
  }

  private validate(d: Decision) {
    const wrong: string[] = [];
    const text = (name: string, value: string, most: number) => {
      if (!value?.trim()) wrong.push(`${name} is empty`);
      else if (value.length > most) wrong.push(`${name} has ${value.length} characters, at most ${most}`);
    };
    if (!SLUG.test(d.id)) wrong.push("the id must be lowercase words joined with '-'");
    text("question", d.question, LIMITS.question);
    text("why", d.why, LIMITS.why);
    if (d.review) {
      if (!d.review.length || d.review.length > 30) wrong.push("a review has 1 to 30 items");
      if (new Set(d.review.map((i) => i.id)).size !== d.review.length) wrong.push("two items have the same id");
      for (const i of d.review) {
        if (!SLUG.test(i.id ?? "")) wrong.push(`item id '${i.id}' must be lowercase words joined with '-'`);
        text(`question of '${i.id}'`, i.question, LIMITS.question);
        if (!Array.isArray(i.options) || i.options.length < 2 || i.options.length > 4) { wrong.push(`item '${i.id}' needs 2 to 4 options: what was chosen and what else is possible`); continue; }
        if (i.html !== undefined && !isHtmlVisual(i.html)) wrong.push(`HTML visual on review item '${i.id}' is malformed`);
        for (const o of i.options) { if (!SLUG.test(o.id ?? "")) wrong.push(`option id '${o.id}' of '${i.id}' must be lowercase words joined with '-'`); text(`label '${o.id}' of '${i.id}'`, o.label, LIMITS.label); if (o.detail !== undefined) text(`detail '${o.id}' of '${i.id}'`, o.detail, LIMITS.detail); if (o.html !== undefined && !isHtmlVisual(o.html)) wrong.push(`HTML visual on option '${o.id}' of '${i.id}' is malformed`); }
        if (new Set(i.options.map((o) => o.id)).size !== i.options.length) wrong.push(`two options of '${i.id}' have the same id`);
        if (!i.options.some((o) => o.id === i.recommended)) wrong.push(`'recommended' of '${i.id}' must name the option that was chosen`);
      }
    }
    const inItems = (d.review ?? []).flatMap((i) => i.options ?? []);
    if (d.options.length === 1 || d.options.length > 4) wrong.push("give 2 to 4 options, or --open when only the user knows the answer");
    for (const o of d.options) {
      if (!SLUG.test(o.id)) wrong.push(`option id '${o.id}' must be lowercase words joined with '-'`);
      text(`label of '${o.id}'`, o.label, LIMITS.label);
      if (o.detail !== undefined) text(`detail of '${o.id}'`, o.detail, LIMITS.detail);
      if (o.html !== undefined && !isHtmlVisual(o.html)) wrong.push(`HTML visual on option '${o.id}' is malformed`);
    }
    if (d.html !== undefined) {
      if (!isList(d.html, isHtmlVisual)) wrong.push("html must be a list of { attachmentId, title, height, caption } produced by --html");
      else {
        if (d.html.length > HTML_VISUAL_LIMITS.card) wrong.push(`at most ${HTML_VISUAL_LIMITS.card} card HTML visuals (--html)`);
        if ((d.review ?? []).filter((i) => i.html !== undefined).length > HTML_VISUAL_LIMITS.reviewItems) wrong.push(`at most ${HTML_VISUAL_LIMITS.reviewItems} review items can have HTML visuals`);
      }
    }
    const htmlVisuals: HtmlVisual[] = [
      ...(Array.isArray(d.html) ? d.html.filter(isHtmlVisual) : []),
      ...[...d.options, ...inItems].filter((o) => o && o.html !== undefined && isHtmlVisual(o.html)).map((o) => o.html!),
      ...(d.review ?? []).filter((i) => i && i.html !== undefined && isHtmlVisual(i.html)).map((i) => i.html!),
    ];
    for (const v of htmlVisuals) if (!fs.existsSync(path.join(t3AttachmentsDir(), `${v.attachmentId}.html`))) wrong.push(`HTML visual ${v.attachmentId} is missing from T3's attachments folder (re-ask with --html)`);
    if (new Set(d.options.map((o) => o.id)).size !== d.options.length) wrong.push("two options have the same id");
    if (d.options.length && !d.step && !d.options.some((o) => o.id === d.recommended)) wrong.push("--recommend must name one of the options");
    if (d.due && !realDate(d.due)) wrong.push("--due must be a real date like 2026-12-30");
    for (const image of [...(d.images ?? []), ...[...d.options, ...inItems].flatMap((o) => o.image ?? [])]) if (!fs.existsSync(path.resolve(this.home, image))) wrong.push(`image ${image} does not exist`);
    for (const file of d.files ?? []) {
      if (!DOCUMENT.test(file)) wrong.push(`the page cannot open ${file}; make it a PDF`);
      else if (!fs.existsSync(path.resolve(this.home, file))) wrong.push(`file ${file} does not exist`);
    }
    for (const said of [d.question, d.why, d.again?.changed ?? "", ...(d.review ?? []).map((i) => i.question ?? ""), ...[...d.options, ...inItems].flatMap((o) => [o.label ?? "", o.detail ?? ""])]) {
      const problem = unreadable(said, Boolean(d.files?.length));
      if (problem && !wrong.includes(problem)) wrong.push(problem);
    }
    if ([...d.options, ...inItems].some((o) => /https?:\/\//.test(o.label + (o.detail ?? "")))) wrong.push("a link inside an option cannot be opened; put it into --why");
    if (d.asker?.runtime === "t3workflow" && !isWorkflowAddress(d.asker.address)) wrong.push("--workflow-run and --workflow-wait are required together, each 1 to 200 characters of ASCII letters, digits or ._:@/-");
    if (wrong.length) throw new Refused(`Not saved: ${wrong.join("; ")}`);
  }

  ask(d: Decision): Decision { return this.locked(() => this.add(d)); }

  private add(d: Decision): Decision {
    this.needAgent(d.agent);
    this.validate(d);
    if (!d.machine && !this.tasks(d.agent).has(d.task)) {
      throw new Refused(`agents/${d.agent}/backlog.md has no task '${d.task}'`, [`Its tasks: ${[...this.tasks(d.agent).keys()].join(", ") || "none"}`]);
    }
    const all = this.read().decisions;
    const same = all.find((x) => x.id === d.id);
    if (same) {
      throw new Refused(`'${d.id}' exists already (${stateOf(same)}${same.answer ? `, answered: ${answerText(same)}` : ""})`,
        same.dismissed ? ["Pick a new id; the user closed this card without answering"] : same.answer || same.withdrawn ? ["Act on the answer. If the facts changed, ask under a new id with --again and --changed"] : [`Run \`revise ${d.id}\` to change it`]);
    }
    if (d.again) {
      const earlier = all.find((x) => x.id === d.again!.id);
      if (!earlier?.answer || stateOf(earlier) === "dismissed") throw new Refused(`--again must name an answered decision; '${d.again.id}' is not one`);
    }
    // The same choice on the same task was settled already. A card the user dismissed settles nothing.
    const key = (x: Decision) => x.options.map((o) => o.id).sort().join();
    const settled = d.options.length && !d.step ? all.filter((x) => !x.step && x.agent === d.agent && x.task === d.task && x.answer && stateOf(x) !== "dismissed" && key(x) === key(d)).sort((a, b) => b.answer!.when.localeCompare(a.answer!.when))[0] : undefined;
    if (settled && d.again?.id !== settled.id) {
      throw new Refused(`The user already answered this in '${settled.id}': ${answerText(settled)}`,
        [`Act on that answer. If the facts changed: --again ${settled.id} --changed "<what changed>"`, "If it is a different question, give the options ids that say so"]);
    }
    d.at ??= new Date().toISOString();
    this.write(d, true);
    return d;
  }

  /** Changes one decision when it is in one of the given states. */
  private change(id: string, allowed: State[], edit: (d: Decision) => void): Decision {
    return this.locked(() => this.edit(id, allowed, edit));
  }

  private edit(id: string, allowed: State[], edit: (d: Decision) => void): Decision {
    const d = this.get(id);
    const state = stateOf(d);
    if (!allowed.includes(state)) throw new Refused(`'${id}' is ${state}${d.answer ? `: ${answerText(d)}` : ""}`, [`This works only while it is ${allowed.join(" or ")}`]);
    edit(d);
    this.write(d);
    return d;
  }

  revise(id: string, fields: Partial<Decision>) {
    return this.locked(() => {
      const { decisions } = this.read(), card = cardOf(this.get(id), decisions);
      if (card.id !== id && Object.keys(fields).some((name) => name !== "task")) throw new Refused(`'${id}' joined '${card.id}', whose words belong to the agent that asked it`, [`If your question is another one: \`withdraw ${id}\` and \`ask\` your own`]);
      const others = joinedTo(id, decisions).filter(waits);
      if (others.length && "step" in fields && !fields.step) throw new Refused(`Other agents wait for the step '${id}', so it can't become a question: ${others.map((d) => d.id).join(", ")}`, ["`ask` the question on a card of its own"]);
      const now = this.edit(id, ["open", "later"], (d) => { Object.assign(d, fields); this.validate(d); });
      for (const other of others) this.edit(other.id, ["open", "later"], (d) => { Object.assign(d, shared(now)); });
      return now;
    });
  }

  /** One more agent waits for a card that is there already. It names the card itself; nothing here compares words. */
  join(id: string, who: { agent: string; task: string; why: string; asker?: Asker }): Decision {
    return this.locked(() => {
      this.needAgent(who.agent);
      const { decisions } = this.read(), card = cardOf(this.get(id), decisions), state = stateOf(card), why = who.why.trim();
      if (state !== "open" && state !== "later") throw new Refused(`'${card.id}' is ${state}${card.answer ? `: ${answerText(card)}` : ""}`, [card.answer ? "If that settles yours, act on it. If not, `ask` your own" : "`ask` your own"]);
      if (card.machine) throw new Refused(`'${card.id}' closes by itself; nobody has to wait for it`);
      // The Decisions mod in T3 Code names only the agent that asked. What the user has done is a fact for everybody; a yes covers only what they saw.
      if (!card.step) throw new Refused(`'${card.id}' asks the user to choose, and their choice covers only the agent that asked; only a step they do themselves can be shared`, ["`ask` your own"]);
      const me = (d: Decision) => (who.asker ? JSON.stringify(d.asker) === JSON.stringify(who.asker) : !d.asker && d.agent === who.agent);
      const mine = [card, ...joinedTo(card.id, decisions)].find(me);
      if (mine) throw new Refused(`This thread waits for it already, as '${mine.id}'`);
      if (!why) throw new Refused("--why is empty: say in one line what you will do after it");
      if (why.length > LIMITS.detail || why.includes("\n")) throw new Refused(`--why is one line of at most ${LIMITS.detail} characters`);
      const problem = unreadable(why, false);
      if (problem) throw new Refused(`Not saved: ${problem}`);
      if (!this.tasks(who.agent).has(who.task)) throw new Refused(`agents/${who.agent}/backlog.md has no task '${who.task}'`, [`Its tasks: ${[...this.tasks(who.agent).keys()].join(", ") || "none"}`]);
      const free = (n: number): string => { const name = `${card.id}-${who.task}${n > 1 ? `-${n}` : ""}`; return decisions.some((d) => d.id === name) ? free(n + 1) : name; };
      const d: Decision = { id: free(1), agent: who.agent, task: who.task, ...shared(card), asked: today(), at: new Date().toISOString(), ...(who.asker ? { asker: who.asker } : {}), joins: { id: card.id, why }, ...(card.later ? { later: card.later } : {}) };
      this.write(d, true);
      return d;
    });
  }

  /** The card the user sees and everybody who joined it, as they are now. */
  private everyone(id: string): [Decision, ...Decision[]] {
    const { decisions } = this.read(), card = cardOf(this.get(id), decisions);
    return [card, ...joinedTo(card.id, decisions).filter((d) => cardOf(d, decisions).id === card.id)];
  }

  answer(id: string, option: string | null, words: string, via: "chat" | "screen", picks?: Record<string, string>, given?: Record<string, string>, marked?: Spot[]) {
    return this.locked(() => {
      const [card, ...others] = this.everyone(id), { answer } = this.take(card.id, option, words, via, picks, given, marked);
      for (const other of others.filter(waits)) this.edit(other.id, ["open", "later"], (d) => { d.answer = structuredClone(answer!); delete d.later; });
      return this.get(id);
    });
  }

  private take(id: string, option: string | null, words: string, via: "chat" | "screen", picks?: Record<string, string>, given?: Record<string, string>, marked: Spot[] = []) {
    return this.edit(id, ["open", "later"], (d) => {
      if (option && !d.options.some((o) => o.id === option)) throw new Refused(`'${id}' has no option '${option}'`, [`Options: ${d.options.map((o) => o.id).join(", ") || "none, it takes words only"}`]);
      if (picks && !d.review) throw new Refused(`'${id}' is not a review`);
      for (const [item, o] of Object.entries(picks ?? {})) if (!d.review!.find((i) => i.id === item)?.options.some((x) => x.id === o)) throw new Refused(`'${id}' has no choice '${item}=${o}'`, [`Items: ${d.review!.map((i) => `${i.id} (${i.options.map((x) => x.id).join(", ")})`).join("; ")}`]);
      const at = places(d);
      for (const [place, note] of Object.entries(given ?? {})) if (!at.has(place) || typeof note !== "string") throw new Refused(`'${id}' has no place '${place}' for a note`, [`Places: ${[...at.keys()].join(", ") || "none, it takes words only"}`]);
      const notes = Object.fromEntries(Object.entries(given ?? {}).map(([place, note]) => [place, note.trim()]).filter(([, note]) => note));
      const pictures = picturesOf(d);
      if (!isList(marked, (s) => pictures.has(s.picture) && text(s.text) && isPercent(s.x) && isPercent(s.y))) throw new Refused(`'${id}' has no such spot on a picture`, [`Pictures: ${[...pictures.keys()].join(", ") || "none"}`]);
      const spots = marked.map(({ picture, x, y, text }) => ({ picture, x, y, text: text.trim() })).filter((s) => s.text);
      const noted = Object.keys(notes).length > 0;
      if (!option && !picks && !words.trim() && !noted && !spots.length) throw new Refused("An answer needs an option, words or a note");
      const changed = Object.fromEntries(Object.entries(picks ?? {}).filter(([item, o]) => d.review!.find((i) => i.id === item)!.recommended !== o));
      d.answer = { option, words: words.trim(), via, when: new Date().toISOString(), ...(d.review ? { picks: changed } : {}), ...(noted ? { notes } : {}), ...(spots.length ? { spots } : {}) };
      delete d.later;
    });
  }

  /** Takes back an answer nothing was done with yet, or a postponement. */
  reopen(id: string) {
    return this.locked(() => {
      const all = this.everyone(id), acted = all[0].answer && all.find((d) => d.applied);
      if (acted) throw new Refused(`'${acted.id}' is applied: ${acted.applied!.result}`, ["Nothing can be taken back once one of those who waited has acted on it"]);
      const heard = all.find((d) => d.asker?.runtime === "t3workflow" && d.answer && d.heard && d.heard.until >= d.answer.when);
      if (heard) throw new Refused(`'${heard.id}' was already heard by the workflow; an answer it has been told cannot be taken back`);
      for (const one of all.filter((d) => !d.applied || d === all[0])) this.edit(one.id, ["answered", "later"], (d) => {
        if (d.answer && d.heard && d.heard.until >= d.answer.when) d.takenBack = new Date().toISOString();
        delete d.answer;
        delete d.later;
      });
      return this.get(id);
    });
  }

  later(id: string, until: string) { return this.locked(() => this.postpone(id, until)); }

  private postpone(id: string, until: string) {
    if (!realDate(until) || until <= today()) throw new Refused("--until must be a date after today, like 2026-12-30");
    // "I'll do it tomorrow" is no answer to a step: the card comes back on that day.
    const [card, ...others] = this.everyone(id), states: State[] = card.step ? ["open", "later", "answered"] : ["open", "later"];
    const heard = [card, ...others].find((d) => states.includes(stateOf(d)) && d.asker?.runtime === "t3workflow" && d.answer && d.heard && d.heard.until >= d.answer.when);
    if (heard) throw new Refused(`'${heard.id}' was already heard by the workflow; an answer it has been told cannot be taken back`);
    for (const one of [card, ...others.filter((d) => !d.applied)]) this.edit(one.id, states, (d) => {
      d.later = { until, when: new Date().toISOString(), ...(d.answer?.words ? { words: d.answer.words } : {}), ...(d.answer?.notes ? { notes: d.answer.notes } : {}), ...(d.answer?.spots ? { spots: d.answer.spots } : {}) };
      delete d.answer;
    });
    return this.get(id);
  }

  say(id: string, from: "user" | "agent", text: string) {
    if (!text.trim()) throw new Refused("The line is empty");
    return this.locked(() => {
      const [card] = this.everyone(id), mine = this.get(id);
      // The user reads one conversation under one card, so whoever joined says its name.
      const name = from === "agent" && card.id !== id ? `${slugOf(this.threadRole(mine.asker?.address.thread ?? "").work ?? mine.agent)}: ` : "";
      return this.edit(card.id, ["open", "later", "answered"], (d) => { (d.thread ??= []).push({ from, text: name + text.trim(), when: new Date().toISOString() }); });
    });
  }

  /** Notes that the agent knows everything up to this moment. `answer`: when the answer it was told of was given. */
  heard(id: string, until: string, boss: boolean, answer?: string) {
    this.locked(() => {
      const d = this.get(id);
      d.heard = { until, boss };
      // Taken back while the message was on its way: the agent must hear that too.
      if (answer && !d.answer && !d.applied && !d.withdrawn && !d.dismissed) d.takenBack = new Date().toISOString();
      this.write(d);
    });
  }

  apply(id: string, result: string) { return this.locked(() => this.finish(id, result)); }

  private finish(id: string, result: string) {
    if (!result.trim()) throw new Refused("--result is empty: say what was done with the answer");
    const { step, answer } = this.get(id);
    const said = [answer?.words, ...Object.values(answer?.notes ?? {}), ...(answer?.spots ?? []).map((s) => s.text)].filter(Boolean).join(" / ");
    if (step && answer && !answer.option && PROMISE.test(said)) {
      throw new Refused(`"${said}" is a promise, the step is not done yet`,
        [`Run \`later ${id} --until <YYYY-MM-DD>\` with that day; the card comes back then`, `If it is done after all: \`reopen ${id}\`, then \`answer ${id} done --words "..."\` with what the user said`]);
    }
    return this.change(id, ["answered"], (d) => { d.applied = { result: result.trim(), when: new Date().toISOString() }; });
  }

  withdraw(id: string, reason: string) {
    if (!reason.trim()) throw new Refused("--reason is empty: say why the user no longer has to decide");
    return this.locked(() => {
      const [heir, ...rest] = joinedTo(id, this.read().decisions).filter(waits);
      const gone = this.edit(id, ["open", "later"], (d) => { d.withdrawn = { reason: reason.trim(), when: new Date().toISOString() }; });
      // The others still wait: the first of them takes the card over, with what the user wrote under it.
      if (heir) this.edit(heir.id, ["open", "later"], (d) => { delete d.joins; d.was = id; if (gone.thread) d.thread = gone.thread; });
      for (const other of rest) this.edit(other.id, ["open", "later"], (d) => { d.joins!.id = heir!.id; });
      return gone;
    });
  }

  withdrawRun(run: string, reason: string) {
    if (!isWorkflowPart(run)) throw new Refused("--run must be 1 to 200 characters of ASCII letters, digits or ._:@/-");
    if (!reason.trim()) throw new Refused("--reason is empty: say why the user no longer has to decide");
    return this.locked(() => {
      const reasonText = reason.trim(), when = new Date().toISOString();
      const found = this.read().decisions.filter((d) => d.asker?.runtime === "t3workflow" && d.asker.address.run === run && ["open", "later"].includes(stateOf(d)));
      for (const d of found) {
        d.withdrawn = { reason: reasonText, when };
        this.write(d);
      }
      return found.map((d) => d.id);
    });
  }

  /**
   * The user closes a card without answering: no agent is messaged or woken, and the record stays for audit.
   * Joined copies close with it; nobody takes the card over as on `withdraw`.
   */
  dismiss(id: string, why = "") {
    return this.locked(() => {
      const note = why.trim();
      if (note.length > 240) throw new Refused(`why has ${note.length} characters, at most 240`);
      const d = this.get(id), state = stateOf(d);
      if (state === "dismissed") return d; // idempotent when another request closed it
      if (state === "applied" || state === "withdrawn") {
        const detail = state === "applied" ? `: ${d.applied!.result}` : `: ${d.withdrawn!.reason}`;
        throw new Refused(`'${id}' is ${state}${detail}`, ["Only an open, postponed or answered card can be closed without sending an answer"]);
      }
      const group = this.everyone(id), acted = group.find((one) => stateOf(one) === "applied");
      if (acted) throw new Refused(`'${acted.id}' is applied: ${acted.applied!.result}`, ["Nothing can be dismissed once one of those who waited has acted on it"]);
      const when = new Date().toISOString();
      for (const one of group) if (stateOf(one) !== "dismissed") this.edit(one.id, ["open", "later", "answered"], (x) => {
        x.dismissed = { when, ...(note ? { why: note } : {}) };
      });
      return this.get(id);
    });
  }

  /** What an agent still has to do in the inbox. The stop hook shows these. */
  problems(agent: string): string[] {
    this.needAgent(agent);
    const { decisions, broken } = this.read();
    const mine = decisions.filter((d) => d.agent === agent);
    const tasks = this.tasks(agent);
    const pending = mine.filter((d) => ["open", "later", "answered"].includes(stateOf(d)));
    // A card the user closed is not a missing decision: the agent is not stopped to ask again.
    const dismissed = new Set(mine.filter((d) => stateOf(d) === "dismissed").map((d) => d.task));
    const missing = [...tasks].filter(([task, waits]) => waits && !pending.some((d) => d.task === task) && !dismissed.has(task)).map(([task]) => task);
    // What a worker asked is the worker's to carry out, unless it is gone and the news came here instead.
    const own = (d: Decision) => d.asker?.runtime !== "t3workflow" && (!this.askedByOther(d) || Boolean(d.heard?.boss));
    const answered = mine.filter((d) => stateOf(d) === "answered" && own(d));
    const asked = pending.filter((d) => owesReply(d) && own(d));
    const old = (when?: string) => Boolean(when) && Date.now() - Date.parse(when!) > PATIENCE;
    const stuck = pending.filter((d) => d.asker?.runtime !== "t3workflow" && !own(d) && (old(d.answer?.when) || (owesReply(d) && old(d.thread!.at(-1)!.when))));
    const orphans = pending.filter((d) => stateOf(d) !== "answered" && !d.machine && !tasks.has(d.task));
    return [
      missing.length && `Tasks "waiting for user" without a decision in the inbox: ${missing.join(", ")}. Ask each one, or change its status if nothing is needed from the user.`,
      answered.length && `Answered but not carried out: ${answered.map((d) => `${d.id} (${answerText(d)})`).join(", ")}. Act on each, then \`apply\` it.`,
      asked.length && `The user wrote under: ${asked.map((d) => d.id).join(", ")}. Answer with \`say\`.`,
      stuck.length && `The user answered a worker's question, but nothing happened for hours: ${stuck.map((d) => d.id).join(", ")}. Look at the worker; if it is gone, act on the answer yourself.`,
      orphans.length && `Decisions whose task is gone from the backlog: ${orphans.map((d) => d.id).join(", ")}. \`withdraw\` them or \`revise --task\`.`,
      broken.length && `Unreadable files: ${broken.join("; ")}.`,
    ].filter((line): line is string => Boolean(line));
  }
}
