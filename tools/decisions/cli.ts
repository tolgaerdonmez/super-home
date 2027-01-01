#!/usr/bin/env bun
// The inbox for decisions the user has to take. How agents use it: AGENT.md.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { AxiError, runAxiCli } from "axi-sdk-js";
import { HTML_VISUAL_HEIGHT, publishHtml, validHtmlHeight } from "./t3-html.ts";
import { loadOrchestrators } from "../../orchestrators/orchestrator.ts";
import { Courier, here, sameAddress } from "./deliver.ts";
import { answerText, type Asker, cardOf, type Decision, type HtmlVisual, type Item, isWorkflowPart, joinedTo, notesOf, type Option, owesReply, Refused, stateOf, STEP, Store, today, unheard } from "./store.ts";
import { markedFiles } from "./spots.ts";

const store = new Store();
const orchestrators = await loadOrchestrators(store.home);
// Workers run it from another project's folder.
const RUN = process.env.DECISIONS_COMMAND ?? `bun ${process.cwd() === store.home ? "" : `${store.home}/`}tools/decisions/cli.ts`;
const RULES = `Rules and brief style: ${path.join(import.meta.dir, "AGENT.md")} (WORKER.md is the same file).`;
const withRules = (text: string) => `${text}\n${RULES}`;
const HELP: Record<string, string> = {
  ask: withRules(`usage: ${RUN} ask <id> --task <slug> --question "..." --why "..." (--option ... | --step | --open | --review <file>)
Creates one card. --task defaults to the worker's task in a worker thread.
options:
  --option "id=Label :: detail"  2 to 4 times; Markdown label and detail
  --recommend <id>               required with --option: the option you recommend
  --step                         a task only the user can do (log in, delete, sign); answers are done, not needed, wont or a day
  --open                         no options: only the user knows the answer
  --review <file.json>           small coupled choices on one card; JSON list of items:
                                 [{"id":"corner","question":"Corners?","recommended":"round","options":[{"id":"round","label":"Round","image":"a.png"},{"id":"square","label":"Square"}]}]
                                 "recommended" is what you built; 2 to 4 options per item
  --mine "<why>"                 superagent only: why you ask instead of the worker
  --due <YYYY-MM-DD>             when the answer is needed
  --urgent                       cannot wait for the daily look
  --image "id=path"              image for that option; repeatable
  --image <path>                 image for the whole question; repeatable
  --file <path>                  document to open from the card (PDF, text, HTML, CSV, image, Office; not .md); repeatable
  --html "[id=]path.html"        self-contained HTML visual (inline CSS/SVG/JS, theme vars; no CDNs, no vh); plain path = card-level (up to 4, repeatable), "id=path" = for that option
  --html-height <px>             initial height of --html visuals: 80..2000 (default 360); the frame grows to fit
  --again <id> --changed "..."   asks an answered decision once more; --changed says what changed
  --workflow-run <runId>         T3 workflow: run whose wait receives the answer; needs --workflow-wait
  --workflow-wait <waitName>     T3 workflow: wait that receives the answer signal; needs --workflow-run
  --agent <name>                 only outside a superagent's or worker's thread
Normal asks are answered to the thread that asked; a workflow ask signals the wait, with user notes under single options or picture spots.
example:
  ${RUN} ask site-colour --task new-site --question "Blue or green for the buttons?" --why "Blue matches the rest of the page; green matches the logo." --option "blue=Blue :: matches current pages" --option "green=Green :: closer to the logo" --recommend blue`),
  join: withRules(`usage: ${RUN} join <card> --why "..." [--task <slug>]
Waits on an existing --step card instead of asking it again. --why is one line for the user; --task defaults to the worker's task.
Returns your own id for \`apply\`/\`withdraw\`. Open cards: ${RUN} list --open`),
  revise: withRules(`usage: ${RUN} revise <id> [--task --question --why --option --recommend --step --open --due --urgent --image --file --html --html-height --clear-html]\nOnly the given fields change. New --option values replace all options, new --image values all images, new --file values all files, new --html values all card/option HTML visuals. --clear-html removes all HTML visuals.`),
  list: withRules(`usage: ${RUN} list [--agent <name>] [--all | --open]\nYour own inbox, or --agent's. Default: open, postponed, and answered-not-applied. --all: every state. --open: every open card of all agents.`),
  show: withRules(`usage: ${RUN} show <id>\nOne card in full.`),
  answer: withRules(`usage: ${RUN} answer <id> [option] --words "<what the user wrote>" [--pick item=option] [--note "<option>=<their words>"]\nRecords an answer the user gave in the chat. --pick is for a review: one per item the user changed; without it all stays as chosen.\n--note is what the user said about one option, chosen or not. In a review: "<item>=..." for the question, "<item>.<option>=..." for an option. Repeatable; with a note, --words may be missing.`),
  reopen: withRules(`usage: ${RUN} reopen <id>\nThe user takes back an answer not yet carried out, or a postponement.`),
  later: withRules(`usage: ${RUN} later <id> --until <YYYY-MM-DD>\nPostpones the card; it returns open on that day.`),
  say: withRules(`usage: ${RUN} say <id> "..." [--from user]\nAdds a line under the card; it stays open. --from user records the user's words.`),
  apply: withRules(`usage: ${RUN} apply <id> --result "<what was done>"`),
  withdraw: withRules(`usage: ${RUN} withdraw <id> --reason "..."\n       ${RUN} withdraw --run <runId> --reason "..."\nWithdraws one card, or every open/postponed card of a T3 workflow run with --run.`),
  check: withRules(`usage: ${RUN} check [--agent <name>]\nWhat the agent still has to do here. The stop hook runs the same check.`),
};
const TOP = `usage: ${RUN} <command>
commands[${Object.keys(HELP).length}]: ${Object.keys(HELP).join(", ")}
Run \`${RUN} <command> --help\` for its options. Without a command: the inbox.
${RULES}`;

/** More choices on one card than this get a hint, never a refusal. */
const MANY = 4;
const FLAGS = {
  agent: { type: "string" }, task: { type: "string" }, question: { type: "string" }, why: { type: "string" },
  option: { type: "string", multiple: true }, recommend: { type: "string" }, open: { type: "boolean" }, step: { type: "boolean" },
  due: { type: "string" }, urgent: { type: "boolean" }, image: { type: "string", multiple: true }, file: { type: "string", multiple: true },
  html: { type: "string", multiple: true }, "html-height": { type: "string" }, "clear-html": { type: "boolean" },
  review: { type: "string" }, mine: { type: "string" }, pick: { type: "string", multiple: true }, note: { type: "string", multiple: true }, again: { type: "string" }, changed: { type: "string" }, words: { type: "string" }, until: { type: "string" },
  from: { type: "string" }, result: { type: "string" }, reason: { type: "string" }, all: { type: "boolean" },
  run: { type: "string" }, "workflow-run": { type: "string" }, "workflow-wait": { type: "string" },
} as const;
type Flag = keyof typeof FLAGS;

/** Unknown flags and extra words are refused, never ignored. */
function parse(command: string, args: string[], flags: Flag[], words: [min: number, max: number]) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: FLAGS, allowPositionals: true });
  } catch (error) {
    const message = (error as Error).message;
    const note = command === "ask" && /--workflow-(run|wait)/.test(message) ? "; --workflow-run and --workflow-wait are required together" : "";
    throw new AxiError(message + note, "VALIDATION_ERROR", [HELP[command]!]);
  }
  const extra = Object.keys(parsed.values).filter((f) => !flags.includes(f as Flag));
  const count = parsed.positionals.length;
  if (extra.length || count < words[0] || count > words[1]) {
    throw new AxiError(extra.length ? `\`${command}\` does not take --${extra.join(", --")}` : `\`${command}\` got ${count} plain arguments`, "VALIDATION_ERROR", [HELP[command]!]);
  }
  return { v: parsed.values, p: parsed.positionals as [string, ...string[]] };
}

/** The inbox this thread uses: a superagent's own, a worker's superagent's. Others must name one. */
function agentFor(given?: string): string {
  const role = store.threadRole(), own = role.agent ?? role.workerOf;
  if (own && given && own !== given) throw new Refused(role.agent ? `This thread is '${own}', not '${given}'` : `This thread is a worker of '${own}', not of '${given}'`);
  const agent = own ?? given;
  if (!agent) throw new Refused("This thread is neither a superagent nor a worker", ["Name the agent the decision belongs to with --agent"]);
  store.needAgent(agent);
  return agent;
}

function workflowAsker(v: Record<string, unknown>): Asker | null {
  const run = v["workflow-run"], wait = v["workflow-wait"];
  if (run === undefined && wait === undefined) return null;
  if (!isWorkflowPart(run) || !isWorkflowPart(wait)) throw new Refused("--workflow-run and --workflow-wait are required together, each 1 to 200 characters of ASCII letters, digits or ._:@/-", [HELP.ask!]);
  return { runtime: "t3workflow", address: { run, wait } };
}

const isMine = (d: Decision) => sameAddress(d.asker, here(orchestrators));

/** A superagent changes everything in its own inbox, a worker only what it asked itself. */
function mayChange(id: string) {
  const role = store.threadRole(), d = store.get(id);
  if (role.workerOf && !isMine(d)) {
    const own = joinedTo(id, store.read().decisions).find(isMine);
    throw new Refused(`'${id}' was not asked by this thread`, [own ? `This thread waits for it as '${own.id}'` : "A worker changes only its own questions"]);
  }
  if (role.agent) agentFor(d.agent);
}

/** The user may tell any superagent their answer, also to another one's question. */
function mayPassOn(id: string) {
  if (store.threadRole().workerOf) mayChange(id);
}

/** What the user said here has to reach whoever asked. Returns what this thread should do next. */
async function passOn(id: string, mine: string): Promise<string> {
  const d = store.get(id), role = store.threadRole(), other = store.askedByOther(d), news = unheard(d);
  if (other ? isMine(d) : role.agent === d.agent) {
    if (news) store.heard(id, news, !other);
    return mine;
  }
  const who = other ? (other.runtime === "t3workflow" ? "the workflow" : "the thread that asked") : `'${d.agent}'`;
  if (!news) return `Leave the rest to ${who}`;
  const courier = new Courier(store, orchestrators);
  await courier.round(Date.now(), id);
  if (!unheard(store.get(id))) return `Told ${store.get(id).heard?.boss ? `'${d.agent}'` : who}. Leave the rest to them`;
  return `Leave the rest to ${who}. Not told yet (${courier.holds.get(id) ?? "no way to reach it"}); the decision page sends it as soon as it can`;
}

/** The task a worker was started for, when its title names one. */
function workerTask(): string | undefined {
  const { workerOf } = store.threadRole();
  return workerOf ? store.taskOf(workerOf, process.env.T3CODE_THREAD_ID!) : undefined;
}

/** A path is meant from where the agent stands; the page looks from home. */
function located(file: string): string {
  const from = path.resolve(file);
  return !path.isAbsolute(file) && process.cwd() !== store.home && fs.existsSync(from) ? from : file;
}

type HtmlSpec = string | { path: string; height?: number; title?: string; caption?: string };
function makeVisual(raw: unknown, height: number, created: string[]): HtmlVisual {
  const spec = (typeof raw === "string" ? { path: raw } : raw) as { path?: string; height?: number; title?: string; caption?: string } | null;
  if (!spec || typeof spec !== "object" || typeof spec.path !== "string" || !spec.path.trim()) throw new Refused(`HTML visual must be a file path or { "path": "..." }`);
  const { visual, file } = publishHtml(located(spec.path), { height: spec.height ?? height, ...(spec.title !== undefined ? { title: spec.title } : {}), ...(spec.caption !== undefined ? { caption: spec.caption } : {}) });
  created.push(file);
  return visual;
}

function review(file: string, height = HTML_VISUAL_HEIGHT.default, created: string[] = []): Item[] {
  try {
    const items = JSON.parse(fs.readFileSync(located(file), "utf8")) as (Item & { html?: HtmlSpec })[];
    if (!Array.isArray(items)) throw new Error("it is not a list");
    return items.map((i) => {
      const { html, ...rest } = i;
      return {
        ...rest,
        options: (i.options ?? []).map((o) => { const { html: oh, ...or } = o as Option & { html?: HtmlSpec }; return { ...or, ...(o.image ? { image: located(o.image) } : {}), ...(oh !== undefined ? { html: makeVisual(oh, height, created) } : {}) }; }),
        ...(html !== undefined ? { html: makeVisual(html, height, created) } : {}),
      } as Item;
    });
  } catch (error) { for (const f of created.splice(0)) fs.rmSync(f, { force: true }); throw error instanceof Refused ? new Refused(`--review ${file} cannot be read: ${error.message}`, [HELP.ask!]) : new Refused(`--review ${file} cannot be read: ${(error as Error).message}`, [HELP.ask!]); }
}

/** "place=text" pairs. */
function pairs(flag: string, values: string[]): Record<string, string> {
  const found = new Map<string, string>();
  for (const value of values) {
    const at = value.indexOf("="), key = value.slice(0, at).trim();
    if (at < 1) throw new Refused(`--${flag} "${value}" must look like "id=..."`, [HELP.answer!]);
    if (found.has(key)) throw new Refused(`--${flag} names '${key}' twice; put both into one`);
    found.set(key, value.slice(at + 1).trim());
  }
  return Object.fromEntries(found);
}

function options(values: string[] = []): Option[] {
  return values.map((value) => {
    const at = value.indexOf("=");
    if (at < 1) throw new Refused(`--option "${value}" must look like "id=Label"`);
    const [label, ...detail] = value.slice(at + 1).split(" :: ");
    return { id: value.slice(0, at).trim(), label: label!.trim(), ...(detail.length ? { detail: detail.join(" :: ").trim() } : {}) };
  });
}

/** What this thread sees without naming an inbox. */
function inbox(): (d: Decision) => boolean {
  const role = store.threadRole();
  return role.agent ? (d) => d.agent === role.agent : role.workerOf ? isMine : () => true;
}

/** "id=path" belongs to that option, a plain path to the whole question. */
function withImages(list: Option[], values: string[] = []): { options: Option[]; images?: string[] } {
  values = values.map((v) => { const at = v.indexOf("="); return at > 0 && list.some((o) => o.id === v.slice(0, at)) ? `${v.slice(0, at + 1)}${located(v.slice(at + 1))}` : located(v); });
  const own = new Map<string, string>(), rest: string[] = [];
  for (const value of values) {
    const at = value.indexOf("="), id = value.slice(0, at);
    if (at > 0 && list.some((o) => o.id === id)) own.set(id, value.slice(at + 1)); else rest.push(value);
  }
  return { options: list.map(({ image, ...o }) => (own.has(o.id) ? { ...o, image: own.get(o.id)! } : o)), images: rest.length ? rest : undefined };
}

/** "id=path.html" belongs to that option, a plain path to the whole card. Returns attachment files created (clean up if ask fails). */
function withHtml(list: Option[], values: string[] = [], heightRaw?: string): { options: Option[]; html?: HtmlVisual[]; created: string[] } {
  const height = heightRaw === undefined ? HTML_VISUAL_HEIGHT.default : Number(heightRaw);
  if (!validHtmlHeight(height)) throw new Refused(`--html-height must be an integer from ${HTML_VISUAL_HEIGHT.min} to ${HTML_VISUAL_HEIGHT.max}`);
  const own = new Map<string, string>(), rest: string[] = [];
  for (const value of values) {
    const at = value.indexOf("="), id = at > 0 ? value.slice(0, at) : "";
    if (at > 0 && list.some((o) => o.id === id)) {
      if (own.has(id)) throw new Refused(`--html names option '${id}' twice`);
      own.set(id, value.slice(at + 1));
    } else rest.push(value);
  }
  const created: string[] = [];
  try {
    const htmlFor = (pathArg: string) => { const { visual, file } = publishHtml(located(pathArg), { height }); created.push(file); return visual; };
    const ownHtml = new Map([...own].map(([id, p]) => [id, htmlFor(p)]));
    const cardHtml = rest.map(htmlFor);
    return { options: list.map(({ html, ...o }) => (ownHtml.has(o.id) ? { ...o, html: ownHtml.get(o.id)! } : o)), html: cardHtml.length ? cardHtml : undefined, created };
  } catch (error) { for (const f of created) fs.rmSync(f, { force: true }); throw error; }
}
const withoutHtml = (list: Option[]): Option[] => list.map(({ html, ...o }) => o);
const askedBy = (d: Decision) => {
  const other = store.askedByOther(d);
  if (!other || other.runtime === "t3workflow" || !other.address.thread) return "";
  return store.threadRole(other.address.thread).work ?? "a worker that is settled";
};
const row = (d: Decision, _?: number, all?: Decision[]) => ({
  id: d.id, agent: d.agent, worker: askedBy(d), state: d.joins && all && cardOf(d, all).id !== d.id ? `${stateOf(d)}, waits for ${d.joins.id}` : stateOf(d), question: d.question,
  when: d.urgent ? "urgent" : d.due ? `due ${d.due}` : stateOf(d) === "later" ? `back ${d.later!.until}` : "",
  recommended: d.recommended ?? "", answer: answerText(d),
});
const done = (d: Decision, help: string[] = []) => ({ ok: true, id: d.id, state: stateOf(d), ...(d.answer ? { answer: answerText(d) } : {}), help: [...help, ...(store.threadRole().workerOf ? [] : ['Save with `python3 hooks/home.py save "<what changed>"`'])] });
function doneWithCleanup(created: string[], work: () => Decision) {
  try { return done(work()); } catch (error) { for (const f of created) fs.rmSync(f, { force: true }); throw error; }
}

const commands: Record<string, (args: string[]) => object | Promise<object>> = {
  ask(args) {
    const { v, p: [id] } = parse("ask", args, ["agent", "task", "question", "why", "option", "recommend", "open", "step", "due", "urgent", "image", "file", "html", "html-height", "review", "mine", "again", "changed", "workflow-run", "workflow-wait"], [1, 1]);
    const workflow = workflowAsker(v);
    if (v["html-height"] !== undefined && !v.html) throw new Refused("--html-height needs --html");
    const agent = agentFor(v.agent);
    if ([v.open, v.step, v.review, v.option?.length].filter(Boolean).length !== 1) throw new Refused("Give one of --option, --step, --open or --review", [HELP.ask!]);
    if (!v.option && v.recommend) throw new Refused("There are no options of yours to --recommend");
    const asker = workflow ?? here(orchestrators), role = store.threadRole();
    if (v.mine !== undefined && !v.mine.trim()) throw new Refused("--mine needs the reason why you ask and not the worker");
    if (v.mine && !role.agent) throw new Refused("--mine is only for superagents");
    const workers = role.agent && v.task && !v.mine ? store.workersOn(agent, v.task) : [];
    if (workers.length) {
      throw new Refused(`Task '${v.task}' has an open worker: ${workers.map((w) => `${w.work} (${w.thread})`).join("; ")}`,
        [`Is it a decision inside the worker's task? Then hand it back: write to that thread "ask the user yourself" with what you know. The answer goes straight to the worker, and you see the card with \`${RUN}\``,
          `Is it yours (scope, priority, several tasks, merge, publishing, money, messages to others, a step on this machine)? Then add --mine "<why>"`]);
    }
    if (Boolean(v.again) !== Boolean(v.changed?.trim())) throw new Refused("--again and --changed belong together");
    const height = v["html-height"] !== undefined ? Number(v["html-height"]) : HTML_VISUAL_HEIGHT.default;
    if (!validHtmlHeight(height)) throw new Refused(`--html-height must be an integer from ${HTML_VISUAL_HEIGHT.min} to ${HTML_VISUAL_HEIGHT.max}`);
    const created: string[] = [];
    let d: Decision;
    try {
      const drawn = withHtml(v.step ? STEP : options(v.option), v.html ?? [], v["html-height"]);
      created.push(...drawn.created);
      const reviewHtmlCreated: string[] = [];
      const reviewItems = v.review ? review(v.review, height, reviewHtmlCreated) : undefined;
      created.push(...reviewHtmlCreated);
      d = store.ask({
        id, agent, task: v.task ?? workerTask() ?? "", question: v.question ?? "", why: v.why ?? "",
        ...withImages(drawn.options, v.image), ...(drawn.html ? { html: drawn.html } : {}), recommended: v.recommend ?? null, ...(v.step ? { step: true as const } : {}),
        ...(v.urgent ? { urgent: true as const } : {}), ...(v.due ? { due: v.due } : {}), ...(v.file ? { files: v.file.map(located) } : {}),
        asked: today(), ...(reviewItems ? { review: reviewItems } : {}), ...(v.mine ? { mine: v.mine.trim() } : {}), ...(asker ? { asker } : {}), ...(v.again ? { again: { id: v.again, changed: v.changed! } } : {}),
      });
    } catch (error) { for (const f of created) fs.rmSync(f, { force: true }); throw error; }
    // Only named, never compared: whether it is the same thing is for the agent to say.
    const steps = d.step ? store.read().decisions.filter((x) => x.step && !x.machine && x.id !== d.id && stateOf(x) === "open" && !x.joins) : [];
    return done(d, [...(asker ? [workflow ? "The answer goes to the workflow wait as a signal" : "The answer comes to this thread as a message"] : []),
      ...(steps.length ? [`Other steps the user has open: ${steps.map((x) => `${x.id} ("${x.question}")`).join("; ")}. If one is the very same thing: \`withdraw ${id}\`, then \`${RUN} join <card> --why "..."\``] : []),
      ...((d.review?.length ?? 0) > MANY ? [`${d.review!.length} choices on one card are a lot to read. If one is big or stands alone, \`withdraw\` this card and ask that one by itself`] : [])]);
  },
  join(args) {
    const { v, p: [card] } = parse("join", args, ["agent", "task", "why"], [1, 1]);
    const asker = here(orchestrators), d = store.join(card, { agent: agentFor(v.agent), task: v.task ?? workerTask() ?? "", why: v.why ?? "", ...(asker ? { asker } : {}) });
    return { ...done(d, [...(asker ? ["The answer comes to this thread as a message"] : []), `Not the same after all? \`${RUN} withdraw ${d.id} --reason "..."\`, then \`ask\``]),
      you_wait_for: { question: d.question, why: d.why, options: d.options.map((o) => `${o.id}: ${o.label}${o.detail ? ` (${o.detail})` : ""}`) } };
  },
  revise(args) {
    const { v, p: [id] } = parse("revise", args, ["task", "question", "why", "option", "recommend", "open", "step", "due", "urgent", "image", "file", "html", "html-height", "clear-html"], [1, 1]);
    if (v["clear-html"] && v.html) throw new Refused("Give either --html or --clear-html, not both");
    if (v["html-height"] !== undefined && !v.html) throw new Refused("--html-height needs --html");
    mayChange(id);
    if ((v.open || v.step) && (v.option || v.recommend || (v.open && v.step))) throw new Refused("--open and --step replace the options; give them alone");
    if (v.task && !store.tasks(store.get(id).agent).has(v.task)) throw new Refused(`The backlog has no task '${v.task}'`);
    const fields: Partial<Decision> = {
      ...(v.task ? { task: v.task } : {}), ...(v.question !== undefined ? { question: v.question } : {}), ...(v.why !== undefined ? { why: v.why } : {}),
      ...(v.option ? { options: options(v.option), step: undefined } : {}), ...(v.step ? { options: STEP, recommended: null, step: true as const } : {}), ...(v.recommend ? { recommended: v.recommend } : {}),
      ...(v.open ? { options: [], recommended: null, step: undefined } : {}), ...(v.due ? { due: v.due } : {}),
      ...(v.urgent ? { urgent: true as const } : {}), ...(v.file ? { files: v.file.map(located) } : {}),
    };
    if (v.image) Object.assign(fields, withImages(fields.options ?? store.get(id).options, v.image));
    if (v["clear-html"]) {
      fields.html = undefined;
      fields.options = withoutHtml(fields.options ?? store.get(id).options);
      const oldReview = fields.review ?? store.get(id).review;
      if (oldReview) fields.review = oldReview.map(({ html, options: os, ...i }) => ({ ...i, options: withoutHtml(os) }));
    } else if (v.html) {
      const drawn = withHtml(fields.options ?? store.get(id).options, v.html, v["html-height"]);
      Object.assign(fields, { options: drawn.options, html: drawn.html });
      return doneWithCleanup(drawn.created, () => store.revise(id, fields));
    }
    if (!Object.keys(fields).length) throw new Refused("Nothing to change", [HELP.revise!]);
    return done(store.revise(id, fields));
  },
  list(args) {
    const { v } = parse("list", args, ["agent", "all", "open"], [0, 0]);
    if (v.all && v.open) throw new Refused("Give --all or --open", [HELP.list!]);
    if (v.agent) store.needAgent(v.agent);
    const { decisions, broken } = store.read();
    const mine = v.agent ? (d: Decision) => d.agent === v.agent : v.open ? () => true : inbox();
    const shown = decisions.filter((d) => mine(d) && (v.open ? stateOf(d) === "open" && cardOf(d, decisions).id === d.id : v.all || !["applied", "withdrawn", "dismissed"].includes(stateOf(d))));
    return { count: shown.length, decisions: shown.map((d) => row(d, 0, decisions)), ...(broken.length ? { broken } : {}), help: [`Run \`${RUN} show <id>\` for one in full`] };
  },
  show(args) {
    const { p: [id] } = parse("show", args, [], [1, 1]);
    const d = store.get(id);
    const notes = notesOf(d), marked = markedFiles(store.home, d), joined = joinedTo(id, store.read().decisions).map((x) => ({ id: x.id, agent: x.agent, worker: askedBy(x), why: x.joins!.why }));
    return { state: stateOf(d), ...(joined.length ? { also_waiting: joined } : {}), ...(notes.length ? { user_notes: notes } : {}), ...(marked.length ? { marked_pictures: marked } : {}), ...d };
  },
  async answer(args) {
    const { v, p: [id, option] } = parse("answer", args, ["words", "pick", "note"], [1, 2]);
    mayPassOn(id);
    const notes = v.note && pairs("note", v.note);
    if (!v.words?.trim() && !Object.values(notes ?? {}).some(Boolean)) throw new Refused("--words is missing", ["Quote what the user wrote in the chat. Without their words there is no answer"]);
    const d = store.answer(id, option ?? null, v.words ?? "", "chat", v.pick && pairs("pick", v.pick), notes);
    return done(d, [await passOn(id, `Act on it, then run \`${RUN} apply ${id} --result "..."\``)]);
  },
  async reopen(args) {
    const { p: [id] } = parse("reopen", args, [], [1, 1]);
    mayChange(id);
    const d = store.reopen(id);
    return done(d, [await passOn(id, "Don't act on the old answer")]);
  },
  later(args) {
    const { v, p: [id] } = parse("later", args, ["until"], [1, 1]);
    mayPassOn(id);
    return done(store.later(id, v.until ?? ""));
  },
  async say(args) {
    const { v, p: [id, text] } = parse("say", args, ["from"], [2, 2]);
    if (v.from === "user") mayPassOn(id); else mayChange(id);
    if (v.from && v.from !== "user" && v.from !== "agent") throw new Refused("--from is user or agent");
    const d = store.say(id, (v.from as "user" | "agent") ?? "agent", text!);
    return done(d, v.from === "user" ? [await passOn(id, `Answer with \`${RUN} say ${id} "..."\``)] : []);
  },
  apply(args) {
    const { v, p: [id] } = parse("apply", args, ["result"], [1, 1]);
    mayChange(id);
    return done(store.apply(id, v.result ?? ""));
  },
  withdraw(args) {
    const { v, p } = parse("withdraw", args, ["reason", "run"], [0, 1]);
    const id = p.length ? p[0] : undefined, run = v.run, hasRun = run !== undefined;
    if ((id !== undefined) === hasRun) throw new Refused("Give either a card id or --run <runId>, not both or neither", [HELP.withdraw!]);
    if (hasRun) {
      if (!isWorkflowPart(run)) throw new Refused("--run must be 1 to 200 characters of ASCII letters, digits or ._:@/-", [HELP.withdraw!]);
      if (!(v.reason ?? "").trim()) throw new Refused("--reason is empty: say why the user no longer has to decide");
      return { ok: true, run, withdrawn: store.withdrawRun(run, v.reason!) };
    }
    mayChange(id!);
    const others = joinedTo(id!, store.read().decisions).filter((d) => ["open", "later"].includes(stateOf(d))).length;
    return done(store.withdraw(id!, v.reason ?? ""), others ? [`${others} other ${others === 1 ? "agent waits" : "agents wait"} for it, so the user keeps the card`] : []);
  },
  check(args) {
    const { v } = parse("check", args, ["agent"], [0, 0]);
    const problems = store.problems(agentFor(v.agent));
    return { count: problems.length, problems };
  },
  // Takes the place of the SDK's own `update`, which would look on npm.
  update: () => ({ update: "This tool is part of the home repo and updates with it" }),
};

const wrapped = Object.fromEntries(Object.entries(commands).map(([name, run]) => [name, async (args: string[]) => {
  try {
    return await run(args) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Refused) throw new AxiError(error.message, "VALIDATION_ERROR", error.ways);
    throw error;
  }
}]));

await runAxiCli({
  description: "Decisions the user has to take. A superagent sees its own inbox, a worker its own questions",
  version: "1.0.0",
  topLevelHelp: TOP,
  getCommandHelp: (command) => HELP[command],
  commands: wrapped,
  home: () => {
    const { decisions: all, broken } = store.read();
    const decisions = all.filter(inbox());
    const by = (state: string) => decisions.filter((d) => stateOf(d) === state);
    const { agent } = store.threadRole();
    return {
      waiting_for_user: by("open").map((d) => row(d, 0, all)), postponed: by("later").length,
      answered_not_applied: by("answered").map((d) => ({ id: d.id, agent: d.agent, answer: answerText(d) })),
      user_wrote: decisions.filter((d) => ["open", "later", "answered"].includes(stateOf(d)) && owesReply(d)).map((d) => d.id),
      ...(agent ? { answered_to_workers: decisions.filter((d) => stateOf(d) !== "dismissed" && d.answer && askedBy(d) && Date.now() - Date.parse(d.answer.when) < 2 * 864e5).map((d) => ({ id: d.id, worker: askedBy(d), answer: answerText(d), done: d.applied?.result ?? "not yet" })) } : {}),
      ...(broken.length ? { broken } : {}),
      ...(agent ? { you: agent, your_problems: store.problems(agent) } : {}),
      help: [`Run \`${RUN} show <id>\` for one in full`, `Run \`${RUN} ask --help\` to ask the user something`],
    };
  },
});
