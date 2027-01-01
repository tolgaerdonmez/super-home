import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Presence, Orchestrator } from "../../orchestrators/orchestrator.ts";
import { Courier, secondsLeft } from "./deliver.ts";
import { checkLogin } from "./screen/login.ts";
import { Saver } from "./screen/save.ts";
import { unasked } from "./spoken.ts";
import { drawSpots } from "./spots.ts";
import { answerText, cardOf, type Decision, notesOf, stateOf, Store, today, unheard } from "./store.ts";

let home: string;
let store: Store;
const day = (offset: number) => today(new Date(Date.now() + offset * 86_400_000));
const make = (more: Partial<Decision> = {}): Decision => ({
  id: "send-it", agent: "main", task: "job", question: "Send it?", why: "It is ready.",
  options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes", asked: today(), ...more,
});

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "decisions-"));
  for (const agent of ["main", "other"]) {
    fs.mkdirSync(path.join(home, "agents", agent), { recursive: true });
    fs.writeFileSync(path.join(home, "agents", agent, "role.md"), "x");
  }
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "# Backlog\n\n## Open decisions\n- status: waiting for user\n\n## job\n\n- status: waiting for user\n\n## calm\n- status: queued\n");
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "elsewhere" } } }));
  store = new Store(home);
});
afterEach(() => fs.rmSync(home, { recursive: true }));

function cli(args: string[], thread = "BOSS") {
  const done = Bun.spawnSync(["bun", path.join(import.meta.dir, "cli.ts"), ...args], { env: { ...process.env, DECISIONS_HOME: home, T3CODE_THREAD_ID: thread } });
  return { code: done.exitCode, out: done.stdout.toString() + done.stderr.toString() };
}
const ASK = ["ask", "send-it", "--task", "job", "--question", "Send it?", "--why", "Ready.", "--option", "yes=Yes :: today", "--option", "no=No", "--recommend", "yes"];

test("the user can close a card without sending anything", async () => {
  const at = (thread: string) => ({ runtime: "t3code", address: { thread } });
  const sent: string[] = [], runtime: Orchestrator = { name: "t3code", whereAmI: () => null, presence: async () => "free", send: async (_, text) => { sent.push(text); } };
  store.ask(make({ id: "open-one", asker: at("W") }));
  store.dismiss("open-one", "  eski kaldı  ");
  expect(store.get("open-one").dismissed).toMatchObject({ why: "eski kaldı", when: expect.any(String) });
  expect(stateOf(store.get("open-one"))).toBe("dismissed");
  expect(fs.existsSync(path.join(home, "agents/main/decisions/open-one.json"))).toBe(true); // kept for audit
  expect(store.problems("main")).toEqual([]); // the waiting task does not ask again
  expect(clientList()).not.toContain("open-one");
  expect(clientList("--open")).not.toContain("open-one");
  expect(cli([]).out).not.toContain("open-one");
  expect(clientList("--all")).toContain("dismissed");
  expect(cli(["show", "open-one"]).out).toMatch(/state: dismissed[^]*eski kaldı/);

  store.ask(make({ id: "later-one" }));
  store.later("later-one", day(2));
  store.dismiss("later-one");
  expect(stateOf(store.get("later-one"), day(2))).toBe("dismissed");
  expect(store.get("later-one").dismissed).toEqual({ when: expect.any(String) });

  store.ask(make({ id: "answered-one", asker: at("W") }));
  store.answer("answered-one", "yes", "eski cevap", "screen");
  expect(unheard(store.get("answered-one"))).not.toBeNull();
  store.dismiss("answered-one", "artık gerek yok");
  expect(stateOf(store.get("answered-one"))).toBe("dismissed");
  expect(unheard(store.get("answered-one"))).toBeNull();
  expect(secondsLeft(store, store.read().decisions, Date.now())).not.toHaveProperty("answered-one");
  await new Courier(store, [runtime]).round(Date.now() + 120_000);
  expect(sent).toEqual([]); // no agent was triggered or messaged
  expect(store.problems("main")).toEqual([]);
  // A dismissed answer is not an answer the next ask is compared with.
  store.ask(make({ id: "asked-again" }));
  expect(stateOf(store.get("asked-again"))).toBe("open");
});

test("closing a card closes all who joined it, with nobody taking it over", () => {
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: bir" }, W2: { task: "calm: iki" } } }));
  const at = (thread: string) => ({ runtime: "t3code", address: { thread } });
  store.ask(make({ id: "login", step: true, question: "Log in?", options: [{ id: "done", label: "Yaptım" }, { id: "wont", label: "Yapmayacağım" }], recommended: null, asker: at("W") }));
  store.join("login", { agent: "main", task: "calm", why: "Then I read the calendar", asker: at("W2") });
  expect(store.dismiss("login", "kullanmıyorum").dismissed).toBeDefined();
  expect(["login", "login-calm"].map((id) => stateOf(store.get(id)))).toEqual(["dismissed", "dismissed"]);
  expect(store.get("login-calm")).toMatchObject({ joins: { id: "login" } }); // no heir takeover
  expect(store.get("login-calm")).not.toHaveProperty("was");
  expect(store.read().decisions.filter((d) => ["open", "later"].includes(stateOf(d)))).toEqual([]);
  expect(store.problems("main")).toEqual([]);
});

test("closing a card is safe to repeat and refused once it is done or withdrawn", () => {
  store.ask(make());
  const once = store.dismiss("send-it", "ilk");
  const twice = store.dismiss("send-it", "ikinci");
  expect(twice.dismissed).toEqual(once.dismissed); // idempotent, first note kept
  store.ask(make({ id: "done", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes" }));
  store.answer("done", "yes", "", "screen");
  store.apply("done", "yapıldı");
  expect(() => store.dismiss("done")).toThrow("is applied");
  store.ask(make({ id: "gone", options: [{ id: "stay", label: "Stay" }, { id: "leave", label: "Leave" }], recommended: "stay" }));
  store.withdraw("gone", "gerek yok");
  expect(() => store.dismiss("gone")).toThrow("is withdrawn");
  expect(() => store.dismiss("send-it", "x".repeat(241))).toThrow("at most 240");
  expect(stateOf(store.get("done"))).toBe("applied");
  expect(stateOf(store.get("gone"))).toBe("withdrawn");
});
const clientList = (flag?: string) => cli(["list", ...(flag ? [flag] : [])]).out;

test("a decision goes from open to applied", () => {
  store.ask(make());
  expect(stateOf(store.get("send-it"))).toBe("open");
  store.answer("send-it", "yes", "gönder", "chat");
  expect(stateOf(store.get("send-it"))).toBe("answered");
  expect(() => store.answer("send-it", "no", "", "screen")).toThrow("answered");
  store.apply("send-it", "sent");
  expect(stateOf(store.get("send-it"))).toBe("applied");
  expect(() => store.reopen("send-it")).toThrow("applied");
});

test("incomplete questions are refused", () => {
  expect(() => store.ask(make({ recommended: null }))).toThrow("recommend");
  expect(() => store.ask(make({ options: [{ id: "yes", label: "Yes" }] }))).toThrow("2 to 4");
  expect(() => store.ask(make({ why: " " }))).toThrow("why is empty");
  expect(() => store.ask(make({ question: "  " }))).toThrow("question is empty");
  expect(() => store.ask(make({ due: "2026-02-31" }))).toThrow("real date");
  expect(() => store.ask(make({ id: "../x" }))).toThrow("id");
  expect(() => store.ask(make({ task: "nope" }))).toThrow("no task");
  expect(store.read().decisions).toEqual([]);
});

test("rich decision briefs and long option details have no character cap", () => {
  const question = `Ship the ${"very ".repeat(60)}long release?`;
  const why = [
    "## Context / current state", "The site is ready. " + "background ".repeat(250),
    "## Why now", "The release waits. " + "stakes ".repeat(250),
    "## Options and trade-offs", "- Blue: matches the pages. " + "reasoning ".repeat(250),
    "## Unknowns", "None verified. " + "assumption ".repeat(250),
    "## Sources", "https://example.com/release " + "evidence ".repeat(250),
  ].join("\n\n");
  const label = `Label ${"wide ".repeat(40)}`.trim();
  const detail = `What happens: ${"effort and risk ".repeat(100)}`.trim();
  expect(question.length).toBeGreaterThan(240);
  expect(why.length).toBeGreaterThan(4000);
  expect(label.length).toBeGreaterThan(120);
  expect(detail.length).toBeGreaterThan(1200);
  expect(cli(["ask", "rich", "--task", "job", "--question", question, "--why", why, "--option", `yes=${label} :: ${detail}`, "--option", "no=No", "--recommend", "yes"]).code).toBe(0);
  const d = store.get("rich");
  expect([d.question, d.why, d.options[0]!.label, d.options[0]!.detail]).toEqual([question, why, label, detail]);
  expect(cli(["show", "rich"]).out).toContain("## Sources");

  store.ask(make({ id: "login-long", step: true, recommended: null, options: [{ id: "done", label: "Done" }, { id: "wont", label: "Won't" }] }));
  const longWhy = "then I continue ".repeat(120).trim();
  expect(store.join("login-long", { agent: "main", task: "calm", why: longWhy, asker: { runtime: "t3code", address: { thread: "W3" } } }).joins!.why).toBe(longWhy);
  expect(() => store.join("login-long", { agent: "main", task: "calm", why: "a\nb", asker: { runtime: "t3code", address: { thread: "W4" } } })).toThrow("one line");
});

test("an answered question is not asked again without a reason", () => {
  store.ask(make());
  store.answer("send-it", "no", "istemiyorum", "chat");
  expect(() => store.ask(make({ question: "Really?" }))).toThrow("exists already");
  expect(() => store.ask(make({ id: "send-it-2" }))).toThrow("istemiyorum");
  store.ask(make({ id: "send-it-2", again: { id: "send-it", changed: "They wrote back" } }));
  expect(stateOf(store.get("send-it-2"))).toBe("open");
});

test("a postponed decision comes back on its day", () => {
  store.ask(make());
  expect(() => store.later("send-it", today())).toThrow("after today");
  const d = store.later("send-it", day(2));
  expect(stateOf(d)).toBe("later");
  expect(stateOf(d, day(2))).toBe("open");
  expect(store.problems("main")).toEqual([]);
});

test("the check finds what an agent left undone", () => {
  expect(store.problems("main")).toEqual([expect.stringContaining("inbox: job.")]);
  store.ask(make());
  expect(store.problems("main")).toEqual([]);
  store.say("send-it", "user", "neden?");
  expect(store.problems("main")).toEqual([expect.stringContaining("wrote under: send-it")]);
  store.say("send-it", "agent", "çünkü");
  store.answer("send-it", "yes", "", "screen");
  expect(store.problems("main")).toEqual([expect.stringContaining("send-it (Yes)")]);
  store.apply("send-it", "sent");
  expect(store.problems("main")).toEqual([expect.stringContaining("inbox: job.")]);
  expect(store.problems("other")).toEqual([]);
});

test("a decision without its task is noticed", () => {
  store.ask(make());
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "# Backlog\n");
  expect(store.problems("main")).toEqual([expect.stringContaining("gone from the backlog: send-it")]);
});

test("one broken file does not hide the others", () => {
  store.ask(make());
  fs.writeFileSync(path.join(home, "agents/main/decisions/bad.json"), "{");
  expect(store.read().decisions).toHaveLength(1);
  expect(store.problems("main")).toEqual([expect.stringContaining("bad.json")]);
});

test("a half right file counts as broken, and the others stay", () => {
  store.ask(make());
  const good = JSON.parse(fs.readFileSync(path.join(home, "agents/main/decisions/send-it.json"), "utf8"));
  const wrong = { a: { review: [{ id: "x", question: "X?" }] }, b: { options: [null] }, c: { files: [7] }, d: { thread: [{ from: "user" }] }, e: { asker: null }, f: { answer: { option: "yes", words: "", via: "screen", when: "x", notes: { yes: 7 } } }, g: { answer: null }, h: { at: 5 } };
  for (const [id, part] of Object.entries(wrong)) fs.writeFileSync(path.join(home, `agents/main/decisions/${id}.json`), JSON.stringify({ ...good, ...part, id }));
  const { decisions, broken } = store.read();
  expect(decisions.map((d) => d.id)).toEqual(["send-it"]);
  expect(broken).toHaveLength(8);
  expect(broken[0]).toContain("'review' is not what it should be");
});

test("urgent first, then by date", () => {
  store.ask(make({ id: "c", options: [], recommended: null }));
  store.ask(make({ id: "b", options: [], recommended: null, due: day(3) }));
  store.ask(make({ id: "a", options: [], recommended: null, urgent: true }));
  expect(store.read().decisions.map((d) => d.id)).toEqual(["a", "b", "c"]);
});

test("the command line works end to end", () => {
  expect(cli(ASK).code).toBe(0);
  expect(store.get("send-it").options[0]).toEqual({ id: "yes", label: "Yes", detail: "today" });
  expect(cli([]).out).toContain("send-it");
  expect(cli(["answer", "send-it", "yes"]).out).toContain("--words");
  expect(cli(["answer", "send-it", "yes", "--words", "gönder"]).code).toBe(0);
  expect(cli(["apply", "send-it", "--result", "sent"]).code).toBe(0);
  expect(cli(["list"]).out).toContain("count: 0");
  expect(cli(["list", "--all"]).out).toContain("applied");
});

test("the command line refuses strangers and typos", () => {
  expect(cli(ASK, "someone").out).toContain("--agent");
  expect(cli([...ASK, "--agent", "other"]).out).toContain("not 'other'");
  const typo = cli([...ASK, "--recomend", "no"]);
  expect(typo.code).not.toBe(0);
  expect(store.read().decisions).toEqual([]);
});

test("any superagent may pass on the user's answer, only the owner acts on it", () => {
  fs.writeFileSync(path.join(home, "agents/other/threads.json"), JSON.stringify({ active: { id: "t3:OTHER" } }));
  store.ask(make());
  expect(cli(["withdraw", "send-it", "--reason", "x"], "OTHER").out).toContain("not 'main'");
  expect(cli(["answer", "send-it", "yes", "--words", "gönder"], "W").code).not.toBe(0);
  expect(cli(["answer", "send-it", "yes", "--words", "gönder"], "OTHER").out).toContain("Leave the rest to 'main'");
  expect(cli(["apply", "send-it", "--result", "x"], "OTHER").code).not.toBe(0);
  expect(store.problems("main")[0]).toContain("send-it");
});

test("revise changes only what is given", () => {
  store.ask(make());
  expect(cli(["revise", "send-it", "--question", "Send it today?"]).code).toBe(0);
  expect(store.get("send-it")).toMatchObject({ question: "Send it today?", recommended: "yes" });
  expect(cli(["revise", "send-it", "--option", "a=A", "--option", "b=B"]).out).toContain("recommend");
});

test("each superagent has its own inbox and sees only that", () => {
  fs.writeFileSync(path.join(home, "agents/other/threads.json"), JSON.stringify({ active: { id: "t3:OTHER" } }));
  fs.writeFileSync(path.join(home, "agents/other/backlog.md"), "## trip\n- status: queued\n");
  store.ask(make());
  store.ask(make({ id: "book-it", agent: "other", task: "trip" }));
  expect(fs.existsSync(path.join(home, "agents/main/decisions/send-it.json"))).toBe(true);
  expect(fs.existsSync(path.join(home, "agents/other/decisions/book-it.json"))).toBe(true);
  expect(() => store.ask(make({ id: "book-it" }))).toThrow("exists already"); // one id, whichever inbox
  for (const command of [[], ["list"]]) {
    expect(cli(command).out).toContain("send-it");
    expect(cli(command).out).not.toContain("book-it");
    expect(cli(command, "someone").out).toContain("book-it");
  }
  expect(cli(["list", "--agent", "other"]).out).toContain("book-it");
});

test("pictures go to their option or to the question", () => {
  for (const f of ["a.png", "b.png"]) fs.writeFileSync(path.join(home, f), "x");
  expect(cli([...ASK, "--image", "yes=a.png", "--image", "b.png"]).code).toBe(0);
  expect(store.get("send-it")).toMatchObject({ options: [{ id: "yes", image: "a.png" }, { id: "no" }], images: ["b.png"] });
  expect(cli(["revise", "send-it", "--image", "yes=a.png", "--image", "no=b.png"]).code).toBe(0);
  expect(store.get("send-it").images).toBeUndefined();
  expect(store.get("send-it").options.map((o) => o.image)).toEqual(["a.png", "b.png"]);
  expect(cli(["revise", "send-it", "--image", "yes=missing.png"]).out).toContain("does not exist");
});

test("a step only the user can do", () => {
  const step = (id: string) => cli(["ask", id, "--task", "job", "--question", "Delete the repo?", "--why", "GitHub refuses me.", "--step"]);
  expect(step("delete-repo").code).toBe(0);
  expect(store.get("delete-repo")).toMatchObject({ step: true, recommended: null, options: [{ id: "done" }, { id: "not-needed" }, { id: "wont" }] });
  store.answer("delete-repo", "done", "", "screen");
  expect(step("trust-folder").code).toBe(0); // another step on the same task is not the same question
});

test("a promise is not a done step: the card comes back on its day", () => {
  const step = { options: [{ id: "done", label: "Yaptım" }, { id: "wont", label: "Yapmayacağım" }], recommended: null, step: true as const };
  store.ask(make(step));
  expect(store.get("send-it").options.map((o) => o.id)).toEqual(["done", "not-needed", "wont"]); // an older card, today's buttons
  store.answer("send-it", null, "yarın yapıcam", "screen");
  expect(cli(["apply", "send-it", "--result", "ok"]).out).toContain("is a promise");
  expect(cli(["later", "send-it", "--until", day(2)]).code).toBe(0);
  expect(store.get("send-it")).toMatchObject({ later: { until: day(2), words: "yarın yapıcam" } });
  expect(stateOf(store.get("send-it"), day(2))).toBe("open");
  store.answer("send-it", "not-needed", "sonra bakarız", "screen");
  store.apply("send-it", "nothing to do"); // a button is clear, whatever the note says
  store.ask(make({ id: "choice" }));
  store.answer("choice", "yes", "", "screen");
  expect(() => store.later("choice", day(1))).toThrow("answered"); // only steps
});

test("markdown files are rejected as card attachments", () => {
  fs.writeFileSync(path.join(home, "plan.md"), "# Plan\n");
  fs.writeFileSync(path.join(home, "notes.txt"), "notes\n");
  expect(() => store.ask(make({ files: ["plan.md"] }))).toThrow("cannot open");
  const refusedMd = cli([...ASK, "--file", "plan.md"]);
  expect(refusedMd.code).not.toBe(0);
  expect(refusedMd.out).toContain("cannot open");
  expect(cli([...ASK, "--file", "notes.txt"]).code).toBe(0);
  expect(store.get("send-it").files).toEqual(["notes.txt"]);
});

test("a card must be readable on the phone and without the chat", () => {
  const refused = (more: Partial<Decision>) => expect(() => store.ask(make(more)));
  refused({ why: "Rezervasyonu sen yapıyorsun; linkler sohbette." }).toThrow("points to the chat");
  refused({ why: "Kopyalayacağın kısa metin sohbette" }).toThrow("points to the chat");
  refused({ why: "The links are in the chat." }).toThrow("points to the chat");
  refused({ why: "Plan: http://localhost:8392." }).toThrow("--file");
  refused({ why: "Sign projects/x/form.pdf." }).toThrow("--file");
  refused({ options: [{ id: "yes", label: "Yes", detail: "https://example.com" }, { id: "no", label: "No" }] }).toThrow("inside an option");
  fs.writeFileSync(path.join(home, "form.pdf"), "x");
  fs.writeFileSync(path.join(home, "run.sh"), "x");
  refused({ files: ["run.sh"] }).toThrow("cannot open");
  refused({ files: ["gone.pdf"] }).toThrow("does not exist");
  store.ask(make({ why: "Sign projects/x/form.pdf; the rest: https://example.com/a.html", files: ["form.pdf"] }));
  store.ask(make({ id: "about-chat", options: [], recommended: null, why: "Agent'lar soruyu yalnızca sohbete yazıyor; bugün sohbetteki yanıtın yetiyor." }));
  expect(cli(["revise", "about-chat", "--file", "form.pdf"]).code).toBe(0);
  expect(store.get("about-chat").files).toEqual(["form.pdf"]);
});

describe("a decision inside a worker's task is the worker's", () => {
  const threads = (workers: object) => fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers }));

  test("a superagent is stopped, by the worker's name or by the backlog entry", () => {
    threads({ W: { task: "job: build it" } });
    expect(cli(ASK).out).toContain("job: build it (W)");
    threads({ W9: { task: "job-screens: build it" } });
    expect(cli(ASK).code).toBe(0); // nothing ties it to the task
    store.withdraw("send-it", "x");
    fs.appendFileSync(path.join(home, "agents/main/backlog.md"), "\n## big\n- worker: [screens](x/W9)\n");
    const big = ASK.map((a) => (a === "job" ? "big" : a === "send-it" ? "send-big" : a));
    expect(cli(big).out).toContain("ask the user yourself");
    expect(cli([...big, "--mine", " "]).code).not.toBe(0);
    expect(cli([...big, "--mine", "publishing"]).code).toBe(0);
    expect(store.get("send-big").mine).toBe("publishing");
    // The worker needs no --task, although its own name is no task.
    expect(cli(["ask", "corners", "--question", "Round?", "--why", "Seen everywhere.", "--open"], "W9").code).toBe(0);
    expect(store.get("corners").task).toBe("big");
    expect(cli([...ASK.slice(0, 1), "x", ...ASK.slice(2), "--mine", "y"], "W9").out).toContain("only for superagents");
  });

  test("the superagent sees what the user told a worker", () => {
    threads({ W: { task: "job: build it" } });
    store.ask(make({ asker: { runtime: "t3code", address: { thread: "W" } } }));
    expect(cli([]).out).toContain("job: build it");
    store.answer("send-it", "yes", "olur", "screen");
    expect(cli([]).out).toMatch(/answered_to_workers[^]*olur[^]*not yet/);
    store.apply("send-it", "built");
    expect(cli([]).out).toMatch(/answered_to_workers[^]*olur[^]*built/);
  });
});

describe("two writers never lose a word", () => {
  /** Another process that does `work` on the card. */
  const other = (work: string) => Bun.spawn(["bun", "-e", `const { Store } = await import(${JSON.stringify(path.join(import.meta.dir, "store.ts"))}); const store = new Store(${JSON.stringify(home)}); ${work}`], { stdout: "pipe", stderr: "pipe" });

  test("an answer given between an agent's read and its write stays", async () => {
    const at = new Date().toISOString(), go = path.join(home, "go");
    const steps: Record<string, (s: Store) => void> = { heard: (s) => s.heard("heard", at, true), say: (s) => s.say("say", "agent", "bir şey"), revise: (s) => s.revise("revise", { why: "New." }) };
    for (const [id, step] of Object.entries(steps)) {
      store.ask(make({ id, options: [{ id: `${id}-yes`, label: "Yes" }, { id: "no", label: "No" }], recommended: "no" }));
      fs.rmSync(go, { force: true });
      const user = other(`const fs = require("node:fs"); process.stdout.write("ready"); while (!fs.existsSync(${JSON.stringify(go)})) await Bun.sleep(2); store.answer("${id}", "${id}-yes", "olur", "screen");`);
      await user.stdout.getReader().read();
      const agent = new Store(home), read = agent.get.bind(agent);
      // The user answers now. Without a lock the answer lands inside this pause and is overwritten.
      agent.get = (x) => { const d = read(x); if (!fs.existsSync(go)) { fs.writeFileSync(go, ""); Bun.sleepSync(300); } return d; };
      step(agent);
      expect([id, await user.exited]).toEqual([id, 0]);
      expect([id, store.get(id).answer?.words]).toEqual([id, "olur"]);
    }
    expect(store.get("heard").heard!.until).toBe(at);
    expect(store.get("say").thread).toHaveLength(1);
  });

  test("many processes on one card", async () => {
    store.ask(make());
    const writers = [0, 1, 2, 3].map((n) => other(`for (let i = 0; i < 25; i++) { store.say("send-it", "user", "${n}-" + i); store.heard("send-it", new Date().toISOString(), true); } if (${n} === 2) store.answer("send-it", "yes", "olur", "screen");`));
    for (const w of writers) expect([await w.exited, await new Response(w.stderr).text()]).toEqual([0, ""]);
    const d = store.get("send-it");
    expect(new Set(d.thread!.map((l) => l.text)).size).toBe(100);
    expect(d.answer!.words).toBe("olur");
  });

  test("one of two processes that ask under one id is told so", async () => {
    const card = JSON.stringify(make());
    const codes = await Promise.all([1, 2, 3].map(() => other(`store.ask(${card});`).exited));
    expect(codes.filter((c) => c === 0)).toHaveLength(1);
  });

  test("a killed process frees the lock, a stuck one is named, and nothing is half saved", async () => {
    store.ask(make());
    const holder = other(`store.locked(() => { process.stdout.write("held"); Bun.sleepSync(60_000); });`);
    await holder.stdout.getReader().read();
    const hasty = new Store(home, 200);
    expect(() => hasty.answer("send-it", "yes", "", "screen")).toThrow("nothing was saved");
    expect(stateOf(store.get("send-it"))).toBe("open"); // reading still works
    holder.kill(9);
    await holder.exited;
    hasty.answer("send-it", "yes", "", "screen");
    expect(stateOf(store.get("send-it"))).toBe("answered");
  });
});

test("a review keeps only what the user changed", () => {
  const item = (id: string) => ({ id, question: `${id}?`, recommended: "a", options: [{ id: "a", label: "A" }, { id: "b", label: "B", image: "b.png" }] });
  fs.writeFileSync(path.join(home, "b.png"), "x");
  const file = path.join(home, "review.json"), ask = (id: string, items: unknown) => { fs.writeFileSync(file, JSON.stringify(items)); return cli(["ask", id, "--task", "job", "--question", "Look over", "--why", "Built.", "--review", file]); };
  expect(ask("look", [{ ...item("x"), recommended: "z" }]).out).toContain("option that was chosen");
  expect(ask("look", [item("x"), item("x")]).out).toContain("same id");
  expect(ask("look", [item("x"), item("y")]).code).toBe(0);
  expect(() => store.answer("look", null, "", "screen", { x: "nope" })).toThrow("no choice");
  store.answer("look", null, "", "screen", { x: "b", y: "a" });
  expect(store.get("look").answer!.picks).toEqual({ x: "b" });
  expect(cli(["show", "look"]).code).toBe(0);
  expect(cli([]).out).toContain("changed 1 of 2: x? → B [x=b]; the rest as chosen");
  expect(ask("again", [item("x")]).code).toBe(0);
  expect(cli(["answer", "again", "--words", "tamam", "--pick", "x=b"]).out).toContain("changed 1 of 1");
  store.ask(make({ id: "fine", options: [], recommended: null, review: [item("x")] }));
  store.answer("fine", null, "", "screen", {});
  expect(cli([]).out).toContain("all as chosen");
});

describe("notes under options and questions", () => {
  const item = (id: string) => ({ id, question: `${id}?`, recommended: "a", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });

  test("on a normal card, also on an option that was not chosen, and alone", () => {
    store.ask(make());
    expect(() => store.answer("send-it", "yes", "", "screen", undefined, { maybe: "x" })).toThrow("no place 'maybe'");
    expect(() => store.answer("send-it", "yes", "", "screen", undefined, { yes: 7 } as any)).toThrow("no place 'yes'");
    expect(() => store.answer("send-it", null, " ", "screen", undefined, { yes: "  " })).toThrow("option, words or a note");
    store.answer("send-it", "yes", "tamam", "screen", undefined, { no: " neredeyse bu ", yes: " " });
    expect(store.get("send-it").answer!.notes).toEqual({ no: "neredeyse bu" });
    expect(cli([]).out).toContain('1 NOTE on option \\"No\\" (not chosen): \\"neredeyse bu\\" | Yes: \\"tamam\\"');
    expect(cli(["show", "send-it"]).out).toMatch(/user_notes[^]*No[^]*neredeyse bu/);
    expect(store.problems("main").join()).toContain("neredeyse bu");
    store.reopen("send-it");
    store.answer("send-it", null, "", "screen", undefined, { no: "ama yarın" });
    expect(cli(["apply", "send-it", "--result", "x"]).out).toContain("no option chosen");
    expect(stateOf(store.get("send-it"))).toBe("applied");
    store.ask(make({ id: "free", options: [], recommended: null }));
    expect(() => store.answer("free", null, "x", "chat", undefined, { yes: "y" })).toThrow("no place");
  });

  test("an answer without notes looks as before", () => {
    store.ask(make());
    store.answer("send-it", "yes", "", "screen", undefined, {});
    expect(store.get("send-it").answer).not.toHaveProperty("notes");
    expect(cli(["show", "send-it"]).out).not.toContain("user_notes");
  });

  test("in a review, on a question and on an option", () => {
    store.ask(make({ id: "look", options: [], recommended: null, review: [item("x"), item("y")] }));
    expect(() => store.answer("look", null, "", "screen", {}, { a: "z" })).toThrow("no place 'a'");
    store.answer("look", null, "", "screen", { x: "b" }, { "y.b": "bu da olur", x: "daha küçük" });
    const out = cli([]).out;
    expect(out).toContain('2 NOTES on question \\"x?\\": \\"daha küçük\\"; on question \\"y?\\", option \\"B\\" (not chosen): \\"bu da olur\\" | changed 1 of 2');
    store.reopen("look");
    store.answer("look", null, "", "screen", {}, { "x.a": "iyi" });
    expect(cli([]).out).toContain("(chosen): \\\"iyi\\\" | nothing changed by button, see the notes");
  });

  test("a promise in a note is a promise, and stays when the step is put off", () => {
    store.ask(make({ step: true, recommended: null, options: [{ id: "done", label: "Yaptım" }, { id: "wont", label: "Yapmayacağım" }] }));
    store.answer("send-it", null, "", "screen", undefined, { done: "yarın" });
    expect(() => store.apply("send-it", "ok")).toThrow("is a promise");
    expect(store.later("send-it", day(1)).later).toMatchObject({ notes: { done: "yarın" } });
  });

  test("the command line records them, and the superagent sees them", () => {
    store.ask(make({ asker: { runtime: "t3code", address: { thread: "W" } } }));
    expect(cli(["answer", "send-it", "--note", "yes"]).out).toContain("must look like");
    expect(cli(["answer", "send-it", "--note", "yes=a", "--note", "yes=b"]).out).toContain("twice");
    expect(cli(["answer", "send-it", "--note", "yes="]).out).toContain("--words is missing");
    expect(cli(["answer", "send-it", "--note", "yes=a=b olsun"]).code).toBe(0);
    expect(store.get("send-it").answer).toMatchObject({ option: null, words: "", via: "chat", notes: { yes: "a=b olsun" } });
    expect(cli([]).out).toMatch(/answered_to_workers[^]*a=b olsun/);
  });
});

describe("notes on a spot of a picture", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const spot = (picture: string, x: number, y: number, text: string) => ({ picture, x, y, text });
  const ask = () => { fs.writeFileSync(path.join(home, "a.png"), png); return store.ask(make({ images: ["a.png"], options: [{ id: "yes", label: "Yes", image: "a.png" }, { id: "no", label: "No" }] })); };

  test("alone they are an answer; each says which picture, where and what", () => {
    ask();
    const d = store.answer("send-it", null, "", "screen", undefined, undefined, [spot("option/yes", 77.4, 29, " küçülsün "), spot("0", 1, 2, "bu ne?"), spot("option/yes", 5, 95, "ikinci"), spot("0", 3, 3, " ")]);
    expect(d.answer!.spots).toHaveLength(3);
    expect(notesOf(d)).toEqual([
      'the picture of option "Yes" (not chosen), spot 1 (77% from the left, 29% from the top): "küçülsün"',
      'the picture of option "Yes" (not chosen), spot 2 (5% from the left, 95% from the top): "ikinci"',
      'picture 1 of the card, spot 1 (1% from the left, 2% from the top): "bu ne?"',
    ]);
    expect(answerText(d)).toStartWith("3 NOTES on the picture");
  });

  test("nothing is saved for a picture that isn't there or a place outside it", () => {
    ask();
    for (const wrong of [spot("option/no", 1, 1, "x"), spot("7", 1, 1, "x"), spot("0", 101, 1, "x"), spot("0", NaN, 1, "x"), { picture: "0", x: 1, y: 1 }, null]) expect(() => store.answer("send-it", "yes", "", "screen", undefined, undefined, [wrong as any])).toThrow("no such spot");
    expect(() => store.answer("send-it", "yes", "", "screen", undefined, undefined, "x" as any)).toThrow("no such spot");
    expect(store.get("send-it").answer).toBeUndefined();
  });

  test("the agent gets the picture with the spots marked; without one the words still arrive", async () => {
    fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: {} }));
    const sent: string[] = [], runtime: Orchestrator = { name: "t3code", whereAmI: () => null, presence: async () => "free", send: async (_, text) => { sent.push(text); } };
    ask(); store.answer("send-it", "yes", "", "screen", undefined, undefined, [spot("option/yes", 50, 50, "burası")]);
    await new Courier(store, [runtime]).round(Date.now() + 61_000);
    expect(sent[0]).toContain("burası");
    const file = sent[0]!.match(/aç ve bak: (.*\.png)/)?.[1];
    if (process.platform === "darwin") { expect(fs.readFileSync(file!).subarray(1, 4).toString()).toBe("PNG"); expect(cli(["show", "send-it"]).out).toContain(path.basename(file!)); }
    store.ask(make({ id: "other", task: "calm", images: ["a.png"] })); store.answer("other", "yes", "", "screen", undefined, undefined, [spot("0", 5, 5, "kayıp")]);
    fs.rmSync(path.join(home, "a.png"));
    await new Courier(store, [runtime]).round(Date.now() + 61_000);
    expect(sent[1]).toContain("kayıp"); expect(sent[1]).not.toContain("aç ve bak");
  });

  test("a new marked picture takes those older than a month with it, and nothing else", async () => {
    ask(); const d = store.answer("send-it", "yes", "", "screen", undefined, undefined, [spot("0", 50, 50, "burası")]), folder = path.join(home, "tmp/decision-spots");
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, days] of [["old.png", 31], ["young.png", 29], ["old.txt", 31]] as const) { fs.writeFileSync(path.join(folder, name), "x"); const at = Date.now() / 1000 - days * 86_400; fs.utimesSync(path.join(folder, name), at, at); }
    await drawSpots(home, d).catch(() => {}); // elsewhere than on a Mac nothing is drawn
    expect(fs.readdirSync(folder).filter((name) => !name.startsWith("send-it")).sort()).toEqual(["old.txt", "young.png"]);
  });

  test("they go to everybody who joined, stay when put off, and a bad one breaks only its own card", () => {
    fs.writeFileSync(path.join(home, "a.png"), png); store.ask(make({ images: ["a.png"], step: true, recommended: null }));
    store.join("send-it", { agent: "main", task: "calm", why: "Then I start", asker: { runtime: "t3code", address: { thread: "W2" } } });
    store.answer("send-it", "done", "", "screen", undefined, undefined, [spot("0", 5, 5, "burası")]);
    expect(store.get("send-it-calm").answer!.spots).toEqual(store.get("send-it").answer!.spots);
    fs.writeFileSync(path.join(home, "agents/main/decisions/bad.json"), JSON.stringify({ ...store.get("send-it"), id: "bad", answer: { ...store.get("send-it").answer, spots: [{ x: "1" }] } }));
    expect([store.read().broken.length, store.read().decisions.length]).toEqual([1, 2]);
  });
});

test("cards keep the order they were asked in, and a crowded review gets a hint", () => {
  for (const id of ["z", "m", "a"]) { store.ask(make({ id, options: [], recommended: null })); Bun.sleepSync(2); }
  const old = path.join(home, "agents/main/decisions/older.json");
  fs.writeFileSync(old, JSON.stringify(make({ id: "older", asked: today() })));
  expect(store.read().decisions.map((d) => d.id)).toEqual(["older", "z", "m", "a"]);
  const file = path.join(home, "review.json"), items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, question: "?", recommended: "a", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }));
  const ask = (id: string, n: number) => { fs.writeFileSync(file, JSON.stringify(items(n))); return cli(["ask", id, "--task", "job", "--question", "Look over", "--why", "Built.", "--review", file]); };
  expect(ask("few", 4).out).not.toContain("a lot to read");
  const many = ask("many", 5);
  expect([many.code, many.out.includes("5 choices on one card are a lot")]).toEqual([0, true]);
});

describe("the last message of a turn", () => {
  const said = (text: string, open: Decision[] = [], more: { live?: boolean; asked?: number; told?: string[] } = {}) => {
    const { missing, named } = unasked({ text, live: more.live ?? false }, more.asked ?? 0, open, more.told);
    return missing ? "stop" : named ? named.id : "fine";
  };
  const layout = make({ id: "app-layout", question: "Which layout for the app?" });

  test("an ask without a card stops the agent", () => {
    for (const text of ["Değişti. **Geçerli olması için komutu çalıştırman gerekiyor.**", "Senden beş cevap lazım.", 'Kapatıp **"kapattım"** yazman yeterli.', "Hazır olunca **\"başla\"** yaz.",
      "Bu düzeni silelim mi?", "Two questions are still open for you:", "All merged. I still need your pick."]) expect([text, said(text)]).toEqual([text, "stop"]);
  });

  test("talk that asks for nothing passes", () => {
    for (const text of ["Bitti. Senden bir şey gerekmiyor.", "Ali'den cevabını bekliyoruz.", 'Tabloda "Paper 3" yazısı kenara değiyor.', '**App hazır**, iki yere de konuyor.', "Onayını beklemeden devam ediyorum.",
      "An agent waiting for your answer could have read it.", "Nothing for you to do; I need your patience only in theory, says nothing for you.", "> Senden cevap bekliyorum", "```\nI need your key\n```"]) expect([text, said(text)]).toEqual([text, "fine"]);
  });

  test("a question with a card costs one line, and none when the card is named", () => {
    expect(said("I still need your layout pick, A or B.", [layout])).toBe("app-layout");
    expect(said("I just need your pick: A or B? The layout decides it.", [layout])).toBe("app-layout");
    expect(said("I still need your answer on `app-layout`.", [layout])).toBe("fine");
    expect(said("I still need your answer; the card is in your inbox.", [layout])).toBe("fine");
    expect(said("I still need your word on the backup.", [layout])).toBe("stop");
  });

  test("no stop in a live conversation, after a new card, or twice for one thing", () => {
    const text = "Yedek için komutu çalıştırman gerekiyor.";
    expect(said(text, [], { live: true })).toBe("fine");
    expect(said(text, [], { asked: 1 })).toBe("fine");
    expect(said("Hâlâ yedek komutunu çalıştırman gerekiyor.", [], { told: [text] })).toBe("fine");
  });

  test("the stop hook's check reads the session from its end", async () => {
    const file = path.join(home, "session.jsonl"), at = new Date(Date.now() - 1000).toISOString();
    const user = (content: string, more = {}) => JSON.stringify({ type: "user", timestamp: at, message: { content }, ...more });
    const filler = JSON.stringify({ type: "user", timestamp: at, message: { content: [{ type: "tool_result", content: "x".repeat(6 << 20) }] } });
    const check = (lines: string[]) => {
      fs.writeFileSync(file, lines.join("\n") + "\n");
      const done = Bun.spawnSync(["bun", path.join(import.meta.dir, "check.ts"), "other"], { env: { ...process.env, DECISIONS_HOME: home }, stdin: Buffer.from(JSON.stringify({ last_assistant_message: "Senden beş cevap lazım.", transcript_path: file })) });
      expect(done.stderr.toString()).toBe("");
      return JSON.parse(done.stdout.toString()).problems;
    };
    fs.mkdirSync(path.join(home, "tmp"));
    const auto = user('[T3 Code: the agent in T3 thread "x" sent this message, not the user.] done');
    expect(check([user("yap"), filler])).toEqual([]);
    const typed = JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "queued_command", prompt: "bir de şunu yap" } });
    expect(check([user("yap"), auto, typed, filler])).toEqual([]);
    expect(check([user("yap"), auto, user("skill text", { isMeta: true }), filler])).toEqual([expect.stringContaining("beş cevap")]);
    expect(check([user("yap"), auto, filler])).toEqual([]); // the second time it is known
  });
});

test("the login gets one card a day before, and it goes after a new login", () => {
  const now = Date.now(), hour = 3600_000, ids = () => store.read().decisions.map((d) => [d.id, stateOf(d)]);
  checkLogin(store, null, now);
  checkLogin(store, now + 30 * hour, now);
  expect(ids()).toEqual([]);
  const ends = now + 5 * hour, id = `claude-login-${today(new Date(ends))}`;
  checkLogin(store, ends, now);
  checkLogin(store, ends, now);
  expect(ids()).toEqual([[id, "open"]]);
  expect(store.problems("main").join()).not.toContain(id); // it belongs to no task
  checkLogin(store, now + 30 * 24 * hour, now);
  expect(ids()).toEqual([[id, "withdrawn"]]);
});

test("a login card an agent made already is enough", () => {
  const now = Date.now(), ends = now + 5 * 3600_000;
  store.ask(make({ id: "claude-login" }));
  checkLogin(store, ends, now);
  store.answer("claude-login", "yes", "", "screen");
  checkLogin(store, ends, now);
  expect(store.read().decisions).toHaveLength(1);
});

test("what the page writes is saved once it is quiet, and again when that failed", async () => {
  const saved: string[][] = [], quiet = () => Date.now() + 10_000;
  let error: string | null = "offline";
  const saver = new Saver(store, () => {}, async (_, files) => { saved.push(files.map((f) => path.basename(f))); return error; });
  store.ask(make());
  store.answer("send-it", "yes", "", "screen");
  await saver.round();
  expect(saved).toEqual([]);
  await saver.round(quiet());
  error = null;
  await saver.round(quiet());
  expect(saved).toHaveLength(1); // waits a minute
  await saver.round(Date.now() + 70_000);
  await saver.round(Date.now() + 140_000);
  expect(saved).toEqual([["send-it.json"], ["send-it.json"]]);
});

describe("several agents wait for one card", () => {
  const at = (thread: string) => ({ runtime: "t3code", address: { thread } });
  const threads = () => fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: bir" }, W2: { task: "calm: iki" }, W3: { task: "calm: uc" } } }));
  const step = (more = {}) => store.ask(make({ id: "login", question: "Log in?", options: [{ id: "done", label: "Yaptım" }, { id: "wont", label: "Yapmayacağım" }], recommended: null, step: true, asker: at("W"), ...more }));
  const join = (thread = "W2", more = {}) => store.join("login", { agent: "main", task: "calm", why: "Then I read the calendar", asker: at(thread), ...more });
  const open = () => { const { decisions } = store.read(); return decisions.filter((d) => stateOf(d) === "open" && cardOf(d, decisions).id === d.id).map((d) => d.id); };
  beforeEach(threads);

  test("one card, one answer with its notes for each, and each carries it out for itself", () => {
    step(); expect(join().id).toBe("login-calm"); expect(join("W3").id).toBe("login-calm-2");
    expect(open()).toEqual(["login"]);
    store.answer("login", "done", "tamam", "screen", undefined, { done: "Ardia'da" });
    for (const id of ["login", "login-calm", "login-calm-2"]) expect(store.get(id).answer).toMatchObject({ option: "done", words: "tamam", notes: { done: "Ardia'da" } });
    store.apply("login-calm", "read it");
    expect([stateOf(store.get("login")), stateOf(store.get("login-calm-2"))]).toEqual(["answered", "answered"]);
    expect(() => store.reopen("login")).toThrow("'login-calm' is applied");
  });

  test("the answer may be told to any of them, and is taken back and put off for all", () => {
    step(); join();
    store.answer("login-calm", "done", "yaptım", "chat");
    expect(store.get("login").answer!.words).toBe("yaptım");
    store.heard("login-calm", store.get("login-calm").answer!.when, false);
    store.reopen("login");
    expect([store.get("login").answer, store.get("login-calm").answer]).toEqual([undefined, undefined]);
    expect([store.get("login").takenBack, typeof store.get("login-calm").takenBack]).toEqual([undefined, "string"]); // only who knew it hears of it
    store.answer("login", null, "yarın", "screen");
    store.later("login-calm", day(1));
    expect(["login", "login-calm"].map((id) => stateOf(store.get(id)))).toEqual(["later", "later"]);
    expect(stateOf(join("W3"))).toBe("later"); // who joins a card that is put off waits with it
    store.answer("login", "done", "", "screen");
    expect(stateOf(store.get("login-calm-2"))).toBe("answered");
  });

  test("a card answered again after one of them was done reaches the rest", () => {
    step(); join();
    store.answer("login", null, "x", "screen"); store.apply("login-calm", "done");
    store.later("login", day(1)); store.answer("login", "done", "", "screen");
    expect([stateOf(store.get("login")), store.get("login-calm").answer!.words]).toEqual(["answered", "x"]);
  });

  test("whoever leaves takes the card from nobody", () => {
    step(); join(); join("W3");
    store.say("login", "user", "hangi site?");
    store.withdraw("login-calm-2", "not needed");
    expect(open()).toEqual(["login"]);
    join("W3");
    store.withdraw("login", "found another way");
    expect(open()).toEqual(["login-calm"]);
    expect(store.get("login-calm")).toMatchObject({ was: "login", question: "Log in?", thread: [{ text: "hangi site?" }] });
    expect(store.get("login-calm")).not.toHaveProperty("joins");
    store.answer("login-calm", "done", "", "screen");
    expect(stateOf(store.get("login-calm-3"))).toBe("answered");
    expect(stateOf(store.get("login"))).toBe("withdrawn");
  });

  test("the words belong to who asked, and reach the others", () => {
    step(); join();
    expect(() => store.revise("login-calm", { question: "Mine?" })).toThrow("joined 'login'");
    store.revise("login", { question: "Log in at TUM?" });
    expect(store.get("login-calm").question).toBe("Log in at TUM?");
    store.revise("login-calm", { task: "job" });
    expect([store.get("login-calm").task, store.get("login").task]).toEqual(["job", "job"]);
    store.say("login-calm", "agent", "Takvim için");
    expect(store.get("login").thread![0]).toMatchObject({ from: "agent", text: "calm: Takvim için" });
  });

  test("only what can be shared is joined, once, with a reason", () => {
    step();
    expect(() => join("W")).toThrow("already, as 'login'");
    join(); expect(() => join()).toThrow("already, as 'login-calm'");
    expect(() => join("W3", { why: " " })).toThrow("--why is empty");
    expect(() => join("W3", { why: "line one\nline two" })).toThrow("one line");
    expect(() => join("W3", { task: "nope" })).toThrow("no task 'nope'");
    expect(store.join("login-calm", { agent: "main", task: "calm", why: "y", asker: at("W3") }).joins!.id).toBe("login"); // named by a card that joined itself
    store.answer("login", "done", "", "screen");
    expect(() => join("W9")).toThrow("answered");
    store.ask(make({ id: "look", options: [], recommended: null, review: [{ id: "x", question: "x?", recommended: "a", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }] }));
    expect(() => store.join("look", { agent: "main", task: "calm", why: "y" })).toThrow("only a step");
    store.ask(make({ id: "auto", machine: true, options: [], recommended: null }));
    expect(() => store.join("auto", { agent: "main", task: "calm", why: "y" })).toThrow("closes by itself");
  });

  test("a yes to one agent is no yes to another: only a step is shared, and it stays one", () => {
    store.ask(make());
    expect(() => store.join("send-it", { agent: "main", task: "calm", why: "Then I publish", asker: at("W2") })).toThrow("only a step they do themselves");
    expect(cli(["join", "send-it", "--task", "calm", "--why", "Then I publish"]).out).toContain("ask");
    expect(store.read().decisions).toHaveLength(1);
    step(); join();
    expect(() => store.revise("login", { options: make().options, recommended: "yes", step: undefined })).toThrow("can't become a question");
    expect(stateOf(store.get("login-calm"))).toBe("open"); expect(store.get("login").step).toBe(true);
    store.withdraw("login-calm", "x");
    expect(store.revise("login", { options: make().options, recommended: "yes", step: undefined }).step).toBeUndefined();
  });

  test("a card that is broken or gone hides nobody who joined it", () => {
    step(); join();
    const file = (id: string) => path.join(home, `agents/main/decisions/${id}.json`), good = fs.readFileSync(file("login"), "utf8");
    fs.writeFileSync(file("login"), "{");
    expect(open()).toEqual(["login-calm"]);
    fs.writeFileSync(file("login"), good);
    fs.writeFileSync(file("login-calm"), JSON.stringify({ ...store.get("login-calm"), joins: 5 }));
    expect(store.read().broken).toHaveLength(1);
    store.answer("login", "done", "", "screen");
    expect(stateOf(store.get("login"))).toBe("answered");
    // Older code answers only the card itself: whoever joined it asks for itself then.
    fs.writeFileSync(file("login-calm"), JSON.stringify({ ...JSON.parse(good), id: "login-calm", asker: at("W2"), joins: { id: "login", why: "x" } }));
    expect(open()).toEqual(["login-calm"]);
    store.reopen("login");
    expect(open()).toEqual(["login"]);
    store.answer("login", "done", "", "screen");
    expect(stateOf(store.get("login-calm"))).toBe("answered");
  });

  test("each is told in its own thread under its own id, a settled one through its superagent", async () => {
    const sent: [string, string][] = [], closed = new Set(["W2"]);
    const runtime: Orchestrator = { name: "t3code", whereAmI: () => null, presence: async (a) => (closed.has(a.thread!) ? "closed" : "free"), send: async (a, text) => { sent.push([a.thread!, text]); } };
    step(); join(); join("W3");
    store.answer("login", "done", "", "screen", undefined, { done: "bitti" });
    await new Courier(store, [runtime]).round(Date.now() + 61_000);
    expect(sent.map(([to]) => to).sort()).toEqual(["BOSS", "W", "W3"]);
    const text = Object.fromEntries(sent);
    expect(text.W).toContain("apply login --result"); expect(text.W3).toContain("apply login-calm-2 --result"); expect(text.BOSS).toContain("apply login-calm --result");
    expect(sent.every(([, t]) => t.includes("bitti"))).toBe(true);
    // Exactly once: later rounds, another one that finishes and a restarted page tell nobody again.
    store.apply("login", "read it");
    for (const minutes of [2, 5, 60]) await new Courier(store, [runtime]).round(Date.now() + minutes * 60_000);
    expect(sent).toHaveLength(3);
  });

  test("taken back before it is told: nobody hears of it; after: each who heard, once", async () => {
    const sent: string[] = [], runtime: Orchestrator = { name: "t3code", whereAmI: () => null, presence: async () => "free", send: async (a, text) => { sent.push(`${a.thread}: ${text}`); } };
    const round = (minutes: number) => new Courier(store, [runtime]).round(Date.now() + minutes * 60_000);
    step(); join();
    store.answer("login", "done", "", "screen"); store.reopen("login");
    await round(2);
    expect(sent).toEqual([]);
    store.answer("login", "done", "", "screen");
    await round(2); expect(sent.map((s) => s.split(":")[0]).sort()).toEqual(["W", "W2"]);
    sent.length = 0; store.reopen("login");
    await round(4); await round(6);
    expect(sent.map((s) => s.split(":")[0]).sort()).toEqual(["W", "W2"]);
    expect(open()).toEqual(["login"]);
  });

  test("the command line: seen by everybody, joined by name, left alone", () => {
    fs.mkdirSync(path.join(home, "orchestrators/t3"), { recursive: true });
    fs.writeFileSync(path.join(home, "orchestrators/t3/orchestrator.ts"), `export default { name: "t3code", whereAmI: (env) => env.T3CODE_THREAD_ID ? { thread: env.T3CODE_THREAD_ID } : null, presence: async () => "free", send: async () => {} };`);
    step();
    expect(cli(["ask", "tum-login", "--step", "--question", "TUM login?", "--why", "x"], "W2").out).toContain('login (\\"Log in?\\")');
    cli(["withdraw", "tum-login", "--reason", "same as login"], "W2");
    expect(cli(["list", "--open"], "W2").out).toContain("login");
    const joined = cli(["join", "login", "--why", "Then I read the calendar"], "W2");
    expect(joined.out).toMatch(/id: login-calm[^]*you_wait_for[^]*Log in\?/);
    expect(cli([], "W2").out).toContain("waits for login");
    expect(cli(["withdraw", "login", "--reason", "x"], "W2").out).toContain("waits for it as 'login-calm'");
    expect(cli(["show", "login"]).out).toContain("Then I read the calendar");
    expect(cli(["withdraw", "login", "--reason", "x"], "W").out).toContain("the user keeps the card");
  });
});

describe("whoever asked gets the answer", () => {
  let sent: { thread: string; text: string }[], presence: Record<string, Presence>, courier: Courier;
  const at = (thread: string) => ({ runtime: "t3code", address: { thread } });
  const soon = () => Date.now() + 10_000, settled = () => Date.now() + 61_000;
  const threads = (data: object) => fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify(data));
  beforeEach(() => {
    sent = []; presence = {};
    const fake: Orchestrator = {
      name: "t3code", whereAmI: () => null,
      async presence({ thread }) { if (presence[thread!] === undefined) return "free"; return presence[thread!]!; },
      async send({ thread }, text) { sent.push({ thread: thread!, text }); },
    };
    courier = new Courier(store, [fake]);
  });

  test("a worker's question goes back to the worker, the superagent's own to it", async () => {
    store.ask(make({ asker: at("W") }));
    store.ask(make({ id: "mine", options: [], recommended: null, asker: at("BOSS") }));
    store.ask(make({ id: "older", options: [], recommended: null })); // from before askers were kept
    store.answer("send-it", "yes", "hadi", "screen");
    store.answer("mine", null, "salı", "screen");
    store.answer("older", null, "evet", "screen");
    expect(store.problems("main").join()).not.toContain("send-it"); // not the superagent's to carry out
    await courier.round(settled());
    expect(sent.map((s) => s.thread).sort()).toEqual(["BOSS", "W"]);
    expect(sent.find((s) => s.thread === "W")!.text).toContain('Yes: "hadi"');
    expect(sent.find((s) => s.thread === "BOSS")!.text).toMatch(/mine[^]*salı[^]*older[^]*evet/);
    await courier.round(settled());
    expect(sent).toHaveLength(2); // told once
  });

  test("notes stand before the pick, and the agent is told to read them", async () => {
    store.ask(make({ asker: at("W") }));
    store.ask(make({ id: "look", options: [], recommended: null, asker: at("W"), review: [{ id: "corner", question: "Corners?", recommended: "round", options: [{ id: "round", label: "Round" }, { id: "square", label: "Square" }] }] }));
    store.answer("send-it", null, "", "screen", undefined, { no: "neredeyse\nbu" });
    store.answer("look", null, "", "screen", { corner: "square" }, { "corner.square": "ama ince" });
    await courier.round(settled());
    const { text } = sent[0]!;
    expect(sent).toHaveLength(1);
    expect(text).toMatch(/ÖNCE OKU, 1 not[^]*option "No" \(not chosen\): "neredeyse\n +bu"[^]*Cevabı: seçim yapmadı, yalnızca not yazdı\n  Notlarıyla birlikte/);
    expect(text).toMatch(/question "Corners\?", option "Square" \(chosen\): "ama ince"[^]*Cevabı: changed 1 of 1/);
  });

  test("a minute to change one's mind, and one message for several answers", async () => {
    store.ask(make({ asker: at("W") }));
    store.ask(make({ id: "b", options: [], recommended: null, asker: at("W") }));
    store.answer("send-it", "yes", "", "screen");
    await courier.round(soon());
    expect(sent).toEqual([]);
    store.reopen("send-it");
    await courier.round(settled());
    expect(sent).toEqual([]); // taken back before anyone knew
    store.answer("send-it", "no", "", "screen");
    store.answer("b", null, "x", "screen");
    await courier.round(settled());
    expect(sent).toHaveLength(1);
    await Bun.sleep(2); // two steps in one millisecond look like one
    store.reopen("send-it");
    await courier.round(soon());
    expect(sent[1]!.text).toContain("geri aldı");
    await Bun.sleep(2); // two steps in one millisecond look like one
    store.answer("send-it", "yes", "", "screen");
    await courier.round(settled());
    expect(sent[2]!.text).toContain("Cevabı: Yes");
  });

  test("while more cards of the same agent wait, its answers are collected", async () => {
    const from = Date.now(), after = (seconds: number) => courier.round(from + seconds * 1000);
    const answered = (id: string, seconds: number) => {
      store.answer(id, null, id, "screen");
      const file = path.join(home, `agents/main/decisions/${id}.json`), d = JSON.parse(fs.readFileSync(file, "utf8"));
      d.answer.when = new Date(from + seconds * 1000).toISOString();
      fs.writeFileSync(file, JSON.stringify(d));
    };
    for (const id of ["one", "two", "three"]) store.ask(make({ id, options: [], recommended: null, asker: at("W") }));
    store.ask(make({ id: "other", options: [], recommended: null, asker: at("V") }));
    answered("one", 0); answered("other", 0);
    await after(61);
    expect(sent.map((s) => s.thread)).toEqual(["V"]); // V has nothing more to ask
    answered("two", 150);
    await after(215);
    expect(sent).toHaveLength(1); // three still waits
    answered("three", 220);
    await after(281); // the last one is answered: only the minute to take it back
    expect(sent).toHaveLength(2);
    for (const id of ["one", "two", "three"]) expect(sent[1]!.text).toContain(`- ${id} (main)`); // asked in one millisecond, so in any order
  });

  test("collecting ends when the user is quiet, and never takes longer than ten minutes", async () => {
    for (const id of ["one", "left"]) store.ask(make({ id, options: [], recommended: null, asker: at("W") }));
    store.answer("one", null, "x", "screen");
    await courier.round(Date.now() + 170_000);
    expect(sent).toEqual([]);
    await courier.round(Date.now() + 181_000);
    expect(sent).toHaveLength(1);
    store.say("left", "user", "neden?"); // a question is not held back
    await courier.round(soon());
    expect(sent).toHaveLength(2);
  });

  test("an answer taken back while the message is on its way is taken back for the agent too", async () => {
    store.ask(make({ asker: at("W") }));
    store.answer("send-it", "yes", "", "screen");
    const send = courier.runtimes[0]!.send;
    courier.runtimes[0]!.send = async (a, text) => { courier.runtimes[0]!.send = send; await send(a, text); store.reopen("send-it"); };
    await courier.round(settled());
    await courier.round(Date.now() + 70_000);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("geri aldı");
  });

  test("a question under the card reaches the asker", async () => {
    store.ask(make({ asker: at("W") }));
    store.say("send-it", "user", "neden?");
    await courier.round(soon());
    expect(sent[0]).toMatchObject({ thread: "W", text: expect.stringContaining('"neden?"') });
  });

  test("a busy or asking thread is left alone until it is free", async () => {
    store.ask(make({ asker: at("W") }));
    store.answer("send-it", "yes", "", "screen");
    for (const state of ["busy", "asking"] as const) {
      presence.W = state;
      await courier.round(settled());
      expect(sent).toEqual([]);
      expect(courier.holds.get("send-it")).toBe(state);
    }
    presence.W = "free";
    await courier.round(settled());
    expect(sent).toHaveLength(1);
    expect(courier.holds.size).toBe(0);
  });

  test("when the worker is gone, its superagent takes over", async () => {
    store.ask(make({ asker: at("W") }));
    store.answer("send-it", "yes", "", "screen");
    presence.W = "closed";
    await courier.round(settled());
    expect(sent[0]).toMatchObject({ thread: "BOSS", text: expect.stringContaining("worker artık açık değil") });
    expect(store.problems("main").join()).toContain("send-it (Yes)");
  });

  test("after a takeover, the new thread of the superagent gets it", async () => {
    store.ask(make({ asker: at("BOSS") }));
    threads({ active: { id: "t3:BOSS2" }, retired: ["t3:BOSS"] });
    store.answer("send-it", "yes", "", "screen");
    expect(store.problems("main").join()).toContain("send-it (Yes)");
    await courier.round(settled());
    expect(sent[0]!.thread).toBe("BOSS2");
    expect(sent[0]!.text).not.toContain("worker");
  });

  test("a failed message is tried again, and nobody to tell is said", async () => {
    store.ask(make({ asker: at("W") }));
    store.answer("send-it", "yes", "", "screen");
    const works = courier.runtimes[0]!.send, quiet = console.error;
    console.error = () => {};
    courier.runtimes[0]!.send = async () => { throw new Error("T3 is closed"); };
    await courier.round(settled());
    console.error = quiet;
    expect(courier.holds.get("send-it")).toBe("unreachable");
    courier.runtimes[0]!.send = works;
    await courier.round(settled());
    expect(sent).toHaveLength(1);
    presence.BOSS = "closed";
    store.ask(make({ id: "c", options: [], recommended: null }));
    store.answer("c", null, "x", "screen");
    await courier.round(settled());
    expect(courier.holds.get("c")).toBe("nobody");
    threads({ active: null });
    await courier.round(settled());
    expect(courier.holds.get("c")).toBe("nobody");
  });

  test("the command line: workers ask, change only their own, and hear what was said in the chat", () => {
    fs.mkdirSync(path.join(home, "orchestrators/t3"), { recursive: true });
    fs.writeFileSync(path.join(home, "orchestrators/t3/orchestrator.ts"), `import fs from "node:fs";
      export default { name: "t3code", whereAmI: (env) => env.T3CODE_THREAD_ID ? { thread: env.T3CODE_THREAD_ID } : null,
        presence: async () => "free", send: async ({ thread }, text) => fs.appendFileSync(${JSON.stringify(path.join(home, "sent"))}, thread + ": " + text) };`);
    threads({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: do it" }, W2: { task: "x" } } });
    store.ask(make({ id: "not-yours" }));
    expect(cli(ASK.filter((a) => a !== "--task" && a !== "job"), "W").code).toBe(0); // the task comes from the worker's title
    expect(store.get("send-it")).toMatchObject({ agent: "main", task: "job", asker: at("W") });
    expect(cli([], "W").out).not.toContain("not-yours");
    expect(cli(["withdraw", "not-yours", "--reason", "x"], "W").out).toContain("not asked by this thread");
    expect(cli(["withdraw", "send-it", "--reason", "x"], "W2").code).not.toBe(0);
    expect(cli(["answer", "send-it", "yes", "--words", "hadi"]).out).toContain("Told the thread that asked"); // said to the superagent
    expect(fs.readFileSync(path.join(home, "sent"), "utf8")).toStartWith("W: ");
    expect(cli(["apply", "send-it", "--result", "done"], "W").code).toBe(0);
    // Said to the one who asked: nobody has to be told.
    expect(cli(["answer", "not-yours", "yes", "--words", "olur"]).out).toContain("Act on it");
    expect(fs.readFileSync(path.join(home, "sent"), "utf8")).not.toContain("not-yours");
  });
});
