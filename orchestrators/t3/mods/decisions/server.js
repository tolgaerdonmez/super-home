// Home's decisions in T3 Code. The decision page (tools/decisions/screen) reads, saves and tells the agents;
// this only asks it, so both follow the same rules and nothing here writes a record.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// settings.json in the data folder is for trying it on a copy: { "home", "page", "start": false }.
const settings = (dataDir) => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8")); } catch { return {}; } };
// The host picks T3 Code's language, so a line goes there in each.
const LINES = {
  en: { waiting: (n) => `${n} ${n === 1 ? "decision waits" : "decisions wait"} for you`, urgent: (question) => `Urgent decision: ${question}`, more: (n) => `${n} more`, action: "Start" },
  tr: { waiting: (n) => `${n} karar seni bekliyor`, urgent: (question) => `Acil karar: ${question}`, more: (n) => `${n} karar daha`, action: "Başla" },
};
/** What stands above a writing box about these cards: an urgent one by its name first. */
function lineOf(cards) {
  if (cards.length === 0) return {};
  const urgent = cards.find((d) => d.urgent);
  // The host cuts a line at 200 letters; how many more there are must stay.
  const question = urgent && urgent.question.length > 150 ? `${urgent.question.slice(0, 149)}…` : urgent?.question;
  const inWords = ({ waiting, urgent: named, more, action }) => ({ line: !urgent ? waiting(cards.length) : [named(question), ...(cards.length > 1 ? [more(cards.length - 1)] : [])].join(" · "), action });
  return { ...inWords(LINES.en), languages: { tr: inWords(LINES.tr) } };
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const expandHome = (raw, baseDir) => {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  const expanded = trimmed === "~" ? os.homedir() : trimmed.startsWith("~/") ? path.join(os.homedir(), trimmed.slice(2)) : trimmed;
  return path.resolve(baseDir, expanded);
};
/** How long a new decision shows itself above the writing box, and what else can be chosen. 0: never. */
const SHOW_SECONDS = 15, SECONDS = [0, 10, 15, 30, 60];
const START_AGAIN_MS = 30_000, FINAL = ["told", "applied"];

export default ({ dataDir, send, status, watch }) => {
  const cfg = settings(dataDir);
  const settingsFile = path.join(dataDir, "settings.json");
  const home = expandHome(cfg.home, dataDir);
  if (!home) throw new Error(`Set "home" in ${settingsFile} to your super-home folder.`);
  // A copy of this folder without settings must never reach the real inboxes.
  if (!fs.existsSync(path.join(home, "agents"))) throw new Error(`${home} has no agents/. Set "home" in ${settingsFile}.`);
  const toolDir = expandHome(cfg.toolDir, dataDir) ?? (fs.existsSync(path.join(home, "tools/decisions/screen/open.ts")) ? path.join(home, "tools/decisions") : path.resolve(import.meta.dirname, "../../../../tools/decisions"));
  const page = cfg.page ?? "http://127.0.0.1:4390";
  const start = cfg.start ?? true;
  const pagePort = (() => { try { return new URL(page).port || "4390"; } catch { return "4390"; } })();
  let last = "", moving = false, startedAt = 0;
  const secondsFile = path.join(dataDir, "show.json");
  let seconds = SECONDS.find((one) => one === readJson(secondsFile)) ?? SHOW_SECONDS;
  /** Every decision that was ever here, null before the first look, and by thread the one that came last. */
  let known = null, latest = {}, tell = () => {};

  /** Whose thread is which: a superagent's own, and its workers'. A takeover changes the first. */
  function team() {
    const leads = {}, workers = [], settled = [];
    for (const agent of fs.readdirSync(path.join(home, "agents"))) {
      const threads = readJson(path.join(home, "agents", agent, "threads.json")), [, lead] = /^t3:(.+)$/.exec(threads?.active?.id ?? "") ?? [];
      if (lead) leads[lead] = agent;
      workers.push(...Object.keys(threads?.workers ?? {}));
      settled.push(...Object.keys(threads?.settled ?? {}));
    }
    return { leads, workers, settled };
  }
  /** Which thread asked, and whether it was put off once: the page's state doesn't say. */
  const recordOf = (d) => readJson(path.join(home, "agents", d.agent, "decisions", `${d.id}.json`));

  /** When an answer goes to its agent. The page says how many seconds are left; the moment stays the same, unless a new answer moves it. */
  let goes = {};
  const goesAt = (left = {}) => Object.fromEntries(Object.entries(left).filter(([, seconds]) => seconds > 0).map(([id, seconds]) => { const at = Date.now() + seconds * 1000; return [id, Math.abs((goes[id] ?? 0) - at) < 2500 ? goes[id] : at]; }));
  function take({ decisions, answered, broken, notes, asked, left, goes: before, postponed = null }, lost = false) {
    goes = before ?? goesAt(left);
    const { leads, workers: atWork, settled } = team(), records = new Map(decisions.map((d) => [d.id, recordOf(d)])), askers = Object.fromEntries(decisions.map((d) => [d.id, records.get(d.id)?.asker?.address?.thread ?? null]));
    // A settled worker that somebody woke and that asks something counts again. The others are many, and nothing of theirs waits.
    const asking = new Set(Object.values(askers)), workers = [...new Set([...atWork, ...settled.filter((thread) => asking.has(thread))])];
    const text = JSON.stringify({ decisions, answered, broken, notes, asked, goes, postponed, lost, page, leads, askers, workers });
    moving = lost || Object.values(answered).some((stage) => !FINAL.includes(stage)) || decisions.some((d) => d.thread.at(-1)?.from === "user" && !FINAL.includes(d.progress));
    if (text === last) return;
    last = text;
    send("state", JSON.parse(text));
    // A superagent's thread stands for its own cards and its workers', a worker's for its own. Everywhere else only an urgent one is named.
    const parts = [
      ...workers.map((thread) => [thread, decisions.filter((d) => askers[d.id] === thread)]),
      ...Object.entries(leads).map(([thread, agent]) => [thread, decisions.filter((d) => d.agent === agent)]),
    ];
    // New is what never stood here. One that comes back on its day isn't, and nothing is while the page can't be asked.
    const fresh = known === null ? [] : decisions.filter((d) => !known.has(d.id) && !records.get(d.id)?.later);
    if (!lost) known = new Set([...(known ?? []), ...decisions.map((d) => d.id)]);
    for (const [thread, cards] of parts) { const mine = cards.filter((d) => fresh.includes(d)), one = mine.find((d) => d.urgent) ?? mine[0]; if (one) latest[thread] = one.id; }
    tell = () => status({
      count: decisions.length, ...lineOf(decisions.filter((d) => d.urgent).slice(0, 1)),
      threads: Object.fromEntries(parts.map(([thread, cards]) => [thread, { ...lineOf(cards), ...(seconds > 0 && cards.some((d) => d.id === latest[thread]) ? { show: { id: latest[thread], seconds } } : {}) }])),
    });
    tell();
  }
  async function refresh() {
    try { take(await (await fetch(`${page}/api/state`, { signal: AbortSignal.timeout(5000) })).json()); }
    catch {
      take(last ? JSON.parse(last) : { decisions: [], answered: {}, broken: 0 }, true);
      if (!start || Date.now() - startedAt < START_AGAIN_MS) return;
      startedAt = Date.now();
      // Starts the decisions page server, or does nothing when it is already running.
      execFile("bun", [path.join(toolDir, "screen/open.ts")], { cwd: home, env: { ...process.env, DECISIONS_HOME: home, DECISIONS_PORT: pagePort } }, (error, out, problem) => { if (error) console.error(problem || error.message); void refresh(); });
    }
  }
  // Which of the three looks of the window the reader tries.
  const lookFile = path.join(dataDir, "look.json");
  send("look", readJson(lookFile) ?? "list");
  const sendShow = () => send("show", { seconds, choices: SECONDS });
  sendShow();
  watch(path.join(home, "agents"), refresh);
  setInterval(() => { if (moving) void refresh(); }, 3000);
  // A postponed decision comes back on its day, without any file changing.
  setInterval(refresh, 60_000);

  async function write(where, body) {
    let response;
    try { response = await fetch(page + where, { method: "POST", headers: { "content-type": "application/json", origin: page }, body: JSON.stringify(body) }); }
    catch { throw new Error("Not saved: the decision page can't be reached."); }
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error);
    take(answer);
  }
  const card = (id) => { const found = JSON.parse(last || '{"decisions":[]}').decisions.find((d) => d.id === id); if (!found) throw new Error("There is no such card."); return found; };
  return {
    show({ seconds: next }) { if (!SECONDS.includes(next)) throw new Error("There is no such time."); fs.writeFileSync(secondsFile, JSON.stringify(next)); seconds = next; sendShow(); tell(); },
    look({ look }) { if (!["list", "single", "stage"].includes(look)) throw new Error("There is no such look."); fs.writeFileSync(lookFile, JSON.stringify(look)); send("look", look); },
    /** Snapshot for a full-access place that polls the server part rather than holding iframe topics. */
    async current() {
      if (!last) await refresh();
      return { state: last ? JSON.parse(last) : { decisions: [], answered: {}, broken: 0, lost: true, leads: {}, askers: {} }, look: readJson(lookFile) ?? "list", show: { seconds, choices: SECONDS } };
    },
    answer: ({ id, wording, option, words, picks, notes }) => write("/api/answer", { id, wording, option, words, ...(picks ? { picks } : {}), ...(notes ? { notes } : {}) }),
    ask: ({ id, wording, text }) => write("/api/ask", { id, wording, text }),
    later: ({ id, wording, until }) => write("/api/later", { id, wording, until }),
    dismiss: ({ id, wording, why }) => write("/api/dismiss", { id, ...(wording ? { wording } : {}), ...(why ? { why } : {}) }),
    undo: ({ id }) => write("/api/undo", { id }),
    async image({ id, which }) {
      if (!/^[a-z0-9-]+$/.test(id) || !/^(\d+|option\/[a-z0-9-]+|item\/[a-z0-9-]+\/[a-z0-9-]+)$/.test(which)) throw new Error("There is no such picture.");
      const response = await fetch(`${page}/image/${id}/${which}`);
      if (!response.ok) throw new Error("The picture couldn't be opened.");
      return `data:${response.headers.get("content-type")};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
    },
    /** Static HTML of an HTML visual, for the sandboxed line above the writing box. */
    async html({ attachmentId }) {
      if (typeof attachmentId !== "string" || !/^decision-[a-z0-9-]+-html$/.test(attachmentId)) throw new Error("There is no such visual.");
      const response = await fetch(`${page}/html-attachment/${attachmentId}`);
      if (!response.ok) throw new Error("The visual couldn't be opened.");
      return response.text();
    },
    /** Where the agent that asked can be opened, or null. */
    async thread({ id }) {
      const response = await fetch(`${page}/thread/${card(id).id}`, { redirect: "manual" });
      const [, environmentId, threadId] = /\/threads\/([^/?#]+)\/([^/?#]+)$/.exec(response.headers.get("location") ?? "") ?? [];
      return threadId ? { environmentId: decodeURIComponent(environmentId), threadId: decodeURIComponent(threadId) } : null;
    },
  };
};
