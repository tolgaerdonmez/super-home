import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadOrchestrators } from "../../orchestrators/orchestrator.ts";
import { serve } from "./screen/server.ts";
import { stateOf, Store, today } from "./store.ts";

let home: string, store: Store, t3home: string, logFile: string, modeFile: string, saved: Record<string, string | undefined>;
const KEYS = ["T3CODE_HOME", "FAKE_T3_LOG", "FAKE_T3_MODE", "T3CODE_THREAD_ID", "PATH"] as const;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const day = (offset: number) => today(new Date(Date.now() + offset * 86_400_000));
const fakeT3 = `#!/usr/bin/env bun
import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_T3_LOG, JSON.stringify(args) + "\\n");
const modeFile = process.env.FAKE_T3_MODE;
const mode = modeFile && fs.existsSync(modeFile) ? fs.readFileSync(modeFile, "utf8").trim() : "ok";
if (args[0] === "thread" && args[1] === "show") {
  process.stdout.write(JSON.stringify({ thread: { status: "idle", archived: false, pendingRequestCount: 0, waitingForInput: false, link: "https://example.test/thread" } }) + "\\n");
  process.exit(0);
}
if (args[0] === "workflow" && args[1] === "signal") {
  if (mode === "fail") process.exit(1);
  if (mode === "fail-once") {
    fs.writeFileSync(modeFile, "ok");
    process.exit(1);
  }
  if (mode === "already") {
    process.stdout.write("Already delivered.\\n");
    process.exit(0);
  }
  process.stdout.write("Delivered.\\n");
  process.exit(0);
}
process.exit(0);
`;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "decisions-workflow-"));
  for (const agent of ["main", "other"]) {
    fs.mkdirSync(path.join(home, "agents", agent), { recursive: true });
    fs.writeFileSync(path.join(home, "agents", agent, "role.md"), "x");
  }
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "# Backlog\n\n## job\n- status: waiting for user\n\n## calm\n- status: queued\n");
  fs.writeFileSync(path.join(home, "agents/other/backlog.md"), "# Backlog\n\n## trip\n- status: queued\n");
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: build it" } } }));
  fs.symlinkSync(path.resolve(import.meta.dir, "../../orchestrators"), path.join(home, "orchestrators"));
  t3home = path.join(home, "t3home");
  fs.mkdirSync(path.join(t3home, "bin"), { recursive: true });
  fs.writeFileSync(path.join(t3home, "bin/t3"), fakeT3);
  fs.chmodSync(path.join(t3home, "bin/t3"), 0o755);
  logFile = path.join(home, "t3.log");
  modeFile = path.join(home, "t3.mode");
  saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  process.env.T3CODE_HOME = t3home;
  process.env.FAKE_T3_LOG = logFile;
  process.env.FAKE_T3_MODE = modeFile;
  process.env.PATH = `${path.dirname(process.execPath)}:${path.join(t3home, "bin")}:${process.env.PATH ?? ""}`;
  delete process.env.T3CODE_THREAD_ID;
  store = new Store(home);
});
afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(home, { recursive: true });
});

function env(thread?: string, more: Record<string, string> = {}) {
  const base: Record<string, string | undefined> = {
    ...process.env,
    DECISIONS_HOME: home,
    T3CODE_HOME: t3home,
    FAKE_T3_LOG: logFile,
    FAKE_T3_MODE: modeFile,
    PATH: `${path.dirname(process.execPath)}:${path.join(t3home, "bin")}:${process.env.PATH ?? ""}`,
    ...more,
  };
  delete base.T3CODE_THREAD_ID;
  delete base.DECISIONS_COMMAND;
  if (thread) base.T3CODE_THREAD_ID = thread;
  return base;
}

function cli(args: string[], opts: { thread?: string; more?: Record<string, string> } = {}) {
  const done = Bun.spawnSync(["bun", path.join(import.meta.dir, "cli.ts"), ...args], { env: env(opts.thread, opts.more) });
  return { code: done.exitCode, out: done.stdout.toString() + done.stderr.toString() };
}

const mode = (value: string) => fs.writeFileSync(modeFile, value);
const calls = (): string[][] => (fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const flags = (args: string[]) => Object.fromEntries(args.reduce<[string, string][]>((all, arg, i) => (arg.startsWith("--") ? [...all, [arg, args[i + 1]!]] : all), []));
const askArgs = (id: string, task = "job", yes = "yes", no = "no") => ["ask", id, "--agent", "main", "--task", task, "--question", `${id}?`, "--why", "Needs a choice.", "--option", `${yes}=Yes`, "--option", `${no}=No`, "--recommend", yes];
const baseArgs = (id: string) => askArgs(id);
const normalArgs = (id: string) => askArgs(id, "calm");
const workflowArgs = (id: string, run = "run-1", wait = "wait-1", more: string[] = [], yes = "yes", no = "no") => [...askArgs(id, "job", yes, no), "--workflow-run", run, "--workflow-wait", wait, ...more];
const state = async (base: string) => (await (await fetch(`${base}/api/state`)).json()) as any;
const post = (base: string, where: string, body: object) => fetch(base + where, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });

test("a workflow card is stored with its run and wait, and bad workflow flags are refused", () => {
  const askHelp = cli(["ask", "--help"]).out;
  expect(askHelp).toContain("--workflow-run");
  expect(askHelp).toContain("--workflow-wait");
  expect(cli(["withdraw", "--help"]).out).toContain("--run");
  const ok = cli(workflowArgs("wf-card"));
  expect(ok.code).toBe(0);
  expect(ok.out).toContain("id: wf-card");
  expect(ok.out).toContain("state: open");
  const d = store.get("wf-card");
  expect(d.asker).toEqual({ runtime: "t3workflow", address: { run: "run-1", wait: "wait-1" } });
  expect(stateOf(d)).toBe("open");
  expect(cli(["show", "wf-card"]).out).toMatch(/t3workflow[^]*run-1[^]*wait-1/);
  expect(cli(["list", "--all"]).out).toContain("wf-card");
  const badRecord = path.join(home, "agents/main/decisions/bad-workflow.json");
  fs.writeFileSync(badRecord, JSON.stringify({ ...d, id: "bad-workflow", asker: { runtime: "t3workflow", address: { run: "run 1", wait: "wait-1" } } }));
  expect(store.read().broken.join()).toContain("bad-workflow");
  fs.rmSync(badRecord);
  const bad: [string[], string?][] = [
    [[...baseArgs("wf-a"), "--workflow-run", "run-1"], "--workflow-wait"],
    [[...baseArgs("wf-b"), "--workflow-wait", "wait-1"], "--workflow-run"],
    [[...baseArgs("wf-c"), "--workflow-run", "", "--workflow-wait", "wait-1"]],
    [[...baseArgs("wf-d"), "--workflow-run", "run 1", "--workflow-wait", "wait-1"]],
    [[...baseArgs("wf-e"), "--workflow-run", "run-1", "--workflow-wait", "wait;rm"]],
    [[...baseArgs("wf-f"), "--workflow-run", "r".repeat(201), "--workflow-wait", "wait-1"]],
    [[...baseArgs("wf-g"), "--workflow-run", "run-1", "--workflow-wait", "w".repeat(201)]],
  ];
  for (const [args, names] of bad) {
    const result = cli(args);
    expect(result.code).not.toBe(0);
    if (names) expect(result.out).toContain(names);
  }
  for (const [id, flag, value] of [["wf-run-alone", "--workflow-run", "run-alone"], ["wf-wait-alone", "--workflow-wait", "wait-alone"]] as const) {
    const result = cli([...baseArgs(id), flag, value]);
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("--workflow-run");
    expect(result.out).toContain("--workflow-wait");
  }
  expect(store.read().decisions.map((x) => x.id)).toEqual(["wf-card"]);
  const normal = cli(normalArgs("normal"), { thread: "BOSS" });
  expect(normal.code).toBe(0);
  expect(store.get("normal").asker).toEqual({ runtime: "t3code", address: { thread: "BOSS" } });
  expect(store.get("normal")).not.toHaveProperty("workflow");
});

test("an answer to a workflow card is sent as its structured signal, once", () => {
  expect(cli(workflowArgs("wf-card")).code).toBe(0);
  const answered = cli(["answer", "wf-card", "yes", "--words", "gönder", "--note", "no=ama acele yok"], { thread: "BOSS" });
  expect(answered.code).toBe(0);
  const d = store.get("wf-card");
  expect(d.answer).toMatchObject({ option: "yes", words: "gönder", via: "chat", notes: { no: "ama acele yok" } });
  expect(d.heard).toMatchObject({ until: d.answer!.when, boss: false });
  const log = calls();
  expect(log).toHaveLength(1);
  const [command, sub, raw, ...rest] = log[0]!;
  expect([command, sub]).toEqual(["workflow", "signal"]);
  const payload = JSON.parse(raw!);
  expect(payload).toEqual({ id: "wf-card", option: "yes", words: "gönder", notes: { no: "ama acele yok" }, picks: {}, spots: [], when: d.answer!.when });
  expect(flags(rest)).toEqual({ "--run": "run-1", "--wait": "wait-1", "--id": `decisions:wf-card:${d.answer!.when}` });
  expect(cli(["apply", "wf-card", "--result", "sent"]).code).toBe(0);
  expect(stateOf(store.get("wf-card"))).toBe("applied");

  const file = path.join(home, "review.json");
  fs.writeFileSync(file, JSON.stringify([{ id: "corner", question: "Corners?", recommended: "round", options: [{ id: "round", label: "Round" }, { id: "square", label: "Square" }] }]));
  const reviewed = cli(["ask", "wf-review", "--agent", "main", "--task", "job", "--question", "Look over", "--why", "Built.", "--review", file, "--workflow-run", "run-1", "--workflow-wait", "wait-2"]);
  expect(reviewed.code).toBe(0);
  expect(cli(["answer", "wf-review", "--words", "iyi", "--pick", "corner=square", "--note", "corner=başka"], { thread: "BOSS" }).code).toBe(0);
  const reviewLog = calls();
  expect(reviewLog).toHaveLength(2);
  const reviewPayload = JSON.parse(reviewLog[1]![2]!);
  const review = store.get("wf-review");
  expect(reviewPayload).toEqual({ id: "wf-review", option: null, words: "iyi", notes: { corner: "başka" }, picks: { corner: "square" }, spots: [], when: review.answer!.when });
  expect(flags(reviewLog[1]!.slice(3))).toEqual({ "--run": "run-1", "--wait": "wait-2", "--id": `decisions:wf-review:${review.answer!.when}` });
});

test("a page answer to a workflow wait is delayed, retried with the same signal id, and delivered once", async () => {
  fs.writeFileSync(path.join(home, "pic.png"), png);
  expect(cli(workflowArgs("wf-page", "run-1", "wait-page", ["--image", "yes=pic.png"])).code).toBe(0);
  const server = serve({ store, port: 0, theme: () => "", remote: async () => null, runtimes: await loadOrchestrators(home) });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const first = await state(base);
    const card = first.decisions.find((x: any) => x.id === "wf-page");
    expect(card).toBeDefined();
    expect(card.worker ?? "").toBe("");
    expect(card.talk).toBe(false);
    expect(card).not.toHaveProperty("asker");
    const known = ["id", "question", "why", "agent", "worker", "wording", "progress", "changed", "due", "recommended", "html", "step", "talk", "urgent", "options", "review", "images", "files", "thread"];
    expect(Object.keys(card).filter((key) => !known.includes(key))).toEqual([]);
    const result = await post(base, "/api/answer", { id: "wf-page", wording: card.wording, option: "yes", words: "tamam", notes: { no: "ama yavaş" }, spots: [{ picture: "option/yes", x: 50, y: 50, text: "buraya" }] });
    expect(result.status).toBe(200);
    expect(calls()).toEqual([]);
    expect((await result.json()).left["wf-page"]).toBeWithin(57, 61);
    mode("fail");
    await server.courier.round(Date.now() + 61_000);
    expect(calls()).toHaveLength(1);
    expect(store.get("wf-page").heard).toBeUndefined();
    expect(server.courier.holds.get("wf-page")).toBe("unreachable");
    expect((await state(base)).answered["wf-page"]).toBe("unreachable");
    mode("already");
    await server.courier.round(Date.now() + 62_000);
    expect(calls()).toHaveLength(2);
    expect(calls()[1]).toEqual(calls()[0]);
    const d = store.get("wf-page");
    expect(d.heard).toMatchObject({ until: d.answer!.when, boss: false });
    expect(server.courier.holds.size).toBe(0);
    expect((await state(base)).answered["wf-page"]).toBe("told");
    const [command, sub, raw, ...rest] = calls()[0]!;
    expect([command, sub]).toEqual(["workflow", "signal"]);
    expect(JSON.parse(raw!)).toEqual({ id: "wf-page", option: "yes", words: "tamam", notes: { no: "ama yavaş" }, picks: {}, spots: [{ picture: "option/yes", x: 50, y: 50, text: "buraya" }], when: d.answer!.when });
    expect(flags(rest)).toEqual({ "--run": "run-1", "--wait": "wait-page", "--id": `decisions:wf-page:${d.answer!.when}` });
    await server.courier.round(Date.now() + 180_000);
    expect(calls()).toHaveLength(2);
    expect(cli(["apply", "wf-page", "--result", "done"]).code).toBe(0);
    await server.courier.round(Date.now() + 240_000);
    expect(calls()).toHaveLength(2);
  } finally {
    server.stop(true);
  }
});

test("an ended workflow withdraws its open cards and leaves every other card alone", async () => {
  const ask = (id: string, run: string, wait: string) => cli(workflowArgs(id, run, wait, [], `${id}-yes`, `${id}-no`));
  expect(ask("wf-open", "run-1", "wait-a").code).toBe(0);
  expect(ask("wf-later", "run-1", "wait-b").code).toBe(0);
  expect(cli(["later", "wf-later", "--until", day(2)]).code).toBe(0);
  expect(ask("wf-other", "run-2", "wait-c").code).toBe(0);
  expect(cli(normalArgs("normal"), { thread: "BOSS" }).code).toBe(0);
  expect(ask("wf-answered", "run-1", "wait-d").code).toBe(0);
  expect(cli(["answer", "wf-answered", "wf-answered-yes", "--words", "olur"], { thread: "BOSS" }).code).toBe(0);
  expect(ask("wf-applied", "run-1", "wait-e").code).toBe(0);
  expect(cli(["answer", "wf-applied", "wf-applied-yes", "--words", "olur"], { thread: "BOSS" }).code).toBe(0);
  expect(cli(["apply", "wf-applied", "--result", "done"]).code).toBe(0);
  expect(ask("wf-dismissed", "run-1", "wait-f").code).toBe(0);
  store.dismiss("wf-dismissed", "eski kaldı");
  expect(ask("wf-gone", "run-1", "wait-g").code).toBe(0);
  expect(cli(["withdraw", "wf-gone", "--reason", "eski"]).code).toBe(0);
  expect(cli(["withdraw", "--run", "run-1", "--reason", "   "]).code).not.toBe(0);
  expect(stateOf(store.get("wf-open"))).toBe("open");
  const before = calls().length;
  const cleaned = cli(["withdraw", "--run", "run-1", "--reason", "workflow cancelled"]);
  expect(cleaned.code).toBe(0);
  expect(cleaned.out).toContain("run-1");
  expect(cleaned.out).toContain("wf-open");
  expect(cleaned.out).toContain("wf-later");
  expect(store.get("wf-open").withdrawn).toMatchObject({ reason: "workflow cancelled" });
  expect(store.get("wf-later").withdrawn).toMatchObject({ reason: "workflow cancelled" });
  expect(stateOf(store.get("wf-other"))).toBe("open");
  expect(stateOf(store.get("normal"))).toBe("open");
  expect(stateOf(store.get("wf-answered"))).toBe("answered");
  expect(stateOf(store.get("wf-applied"))).toBe("applied");
  expect(stateOf(store.get("wf-dismissed"))).toBe("dismissed");
  expect(store.get("wf-gone").withdrawn).toMatchObject({ reason: "eski" });
  expect(calls()).toHaveLength(before);
  const again = cli(["withdraw", "--run", "run-1", "--reason", "workflow cancelled"]);
  expect(again.code).toBe(0);
  expect(again.out).toContain("ok: true");
  expect(again.out).toContain("run: run-1");
  expect(again.out).toContain("withdrawn: []");
  expect(store.read().decisions.filter((d) => stateOf(d) === "withdrawn").map((d) => d.id).sort()).toEqual(["wf-gone", "wf-later", "wf-open"]);
  expect(cli(["withdraw", "--run", "run-1"]).code).not.toBe(0);
  expect(cli(["withdraw", "--run", "run 1", "--reason", "x"]).code).not.toBe(0);
  expect(cli(["withdraw", "--run", "run-1", "wf-open", "--reason", "x"]).code).not.toBe(0);
  expect(cli(["withdraw", "--run", "run-2", "--reason", "other ended"]).code).toBe(0);
  expect(stateOf(store.get("wf-other"))).toBe("withdrawn");
  const server = serve({ store, port: 0, theme: () => "", remote: async () => null, runtimes: await loadOrchestrators(home) });
  try {
    await server.courier.round(Date.now() + 300_000);
    expect(calls()).toHaveLength(before);
  } finally {
    server.stop(true);
  }
});

test("a dismissed workflow card sends nothing, and a delivered answer cannot be taken back", async () => {
  expect(cli(workflowArgs("wf-dismiss", "run-9", "wait-dismiss")).code).toBe(0);
  const server = serve({ store, port: 0, theme: () => "", remote: async () => null, runtimes: await loadOrchestrators(home) });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const first = (await state(base)).decisions.find((x: any) => x.id === "wf-dismiss");
    expect((await post(base, "/api/dismiss", { id: "wf-dismiss", wording: first.wording, why: "eski kaldı" })).status).toBe(200);
    expect(stateOf(store.get("wf-dismiss"))).toBe("dismissed");
    await server.courier.round(Date.now() + 120_000);
    expect(calls()).toEqual([]);
    expect(cli(["withdraw", "--run", "run-9", "--reason", "workflow ended"]).code).toBe(0);
    expect(stateOf(store.get("wf-dismiss"))).toBe("dismissed");
    expect(calls()).toEqual([]);

    expect(cli(workflowArgs("wf-answer-dismiss", "run-10", "wait-ad")).code).toBe(0);
    const card2 = (await state(base)).decisions.find((x: any) => x.id === "wf-answer-dismiss");
    expect((await post(base, "/api/answer", { id: "wf-answer-dismiss", wording: card2.wording, option: "yes", words: "" })).status).toBe(200);
    expect(store.get("wf-answer-dismiss").answer).toBeDefined();
    expect((await post(base, "/api/dismiss", { id: "wf-answer-dismiss", wording: card2.wording })).status).toBe(200);
    expect(stateOf(store.get("wf-answer-dismiss"))).toBe("dismissed");
    await server.courier.round(Date.now() + 180_000);
    expect(calls()).toEqual([]);

    expect(cli(workflowArgs("wf-undo", "run-11", "wait-undo")).code).toBe(0);
    const card3 = (await state(base)).decisions.find((x: any) => x.id === "wf-undo");
    expect((await post(base, "/api/answer", { id: "wf-undo", wording: card3.wording, option: "yes", words: "" })).status).toBe(200);
    expect((await post(base, "/api/undo", { id: "wf-undo" })).status).toBe(200);
    expect(stateOf(store.get("wf-undo"))).toBe("open");
    await server.courier.round(Date.now() + 240_000);
    expect(calls()).toEqual([]);
    expect((await post(base, "/api/answer", { id: "wf-undo", wording: card3.wording, option: "yes", words: "" })).status).toBe(200);
    await server.courier.round(Date.now() + 300_000);
    expect(calls()).toHaveLength(1);
    expect(store.get("wf-undo").heard).toMatchObject({ until: store.get("wf-undo").answer!.when, boss: false });
    expect((await post(base, "/api/undo", { id: "wf-undo" })).status).toBe(409);
    expect(stateOf(store.get("wf-undo"))).toBe("answered");
    expect(cli(["apply", "wf-undo", "--result", "done"]).code).toBe(0);
    await server.courier.round(Date.now() + 360_000);
    expect(calls()).toHaveLength(1);
    expect((await post(base, "/api/undo", { id: "wf-undo" })).status).toBe(409);
    expect(stateOf(store.get("wf-undo"))).toBe("applied");
  } finally {
    server.stop(true);
  }
});

test("an aged workflow answer does not nag the superagent, while an open workflow card covers waiting-for-user", () => {
  const hookCheck = () => {
    const run = Bun.spawnSync(["bun", path.join(import.meta.dir, "check.ts"), "main"], { env: env(), stdin: Buffer.from("") });
    return JSON.parse(run.stdout.toString()).problems as string[];
  };
  expect(store.problems("main").join()).toContain("waiting for user");
  expect(cli(workflowArgs("wf-problems", "run-problems", "wait-problems")).code).toBe(0);
  expect(store.problems("main")).toEqual([]);
  expect(hookCheck()).toEqual([]);
  expect(cli(["answer", "wf-problems", "yes", "--words", "olur"], { thread: "BOSS" }).code).toBe(0);
  const answered = store.get("wf-problems");
  expect(answered.heard).toMatchObject({ until: answered.answer!.when, boss: false });
  expect(store.problems("main")).toEqual([]);
  const file = path.join(home, "agents/main/decisions/wf-problems.json");
  const record = JSON.parse(fs.readFileSync(file, "utf8"));
  const aged = new Date(Date.now() - 3 * 3600_000).toISOString();
  record.answer.when = aged;
  record.heard.until = aged;
  fs.writeFileSync(file, JSON.stringify(record));
  expect(store.get("wf-problems").answer!.when).toBe(aged);
  expect(store.problems("main")).toEqual([]);
  expect(hookCheck()).toEqual([]);
});

test("a heard workflow step cannot be postponed, while an unheard one still can", () => {
  const until = day(2);
  const stepArgs = (id: string, task = "job") => ["ask", id, "--agent", "main", "--task", task, "--question", `${id}?`, "--why", "Only the user can do it.", "--step", "--workflow-run", "run-step", "--workflow-wait", `${id}-wait`];
  expect(cli(stepArgs("wf-step-heard")).code).toBe(0);
  expect(cli(["answer", "wf-step-heard", "done", "--words", "yaptım"], { thread: "BOSS" }).code).toBe(0);
  const heard = store.get("wf-step-heard");
  expect(heard.heard).toMatchObject({ until: heard.answer!.when, boss: false });
  expect(calls()).toHaveLength(1);
  const refused = cli(["later", "wf-step-heard", "--until", until]);
  expect(refused.code).not.toBe(0);
  expect(stateOf(store.get("wf-step-heard"))).toBe("answered");
  expect(store.get("wf-step-heard").answer).toEqual(heard.answer);
  expect(store.get("wf-step-heard").later).toBeUndefined();
  expect(calls()).toHaveLength(1);
  expect(cli(["apply", "wf-step-heard", "--result", "done"]).code).toBe(0);
  expect(stateOf(store.get("wf-step-heard"))).toBe("applied");

  expect(cli(stepArgs("wf-step-unheard", "calm")).code).toBe(0);
  mode("fail");
  expect(cli(["answer", "wf-step-unheard", "done", "--words", "yarın yapıcam"], { thread: "BOSS" }).code).toBe(0);
  expect(store.get("wf-step-unheard").heard).toBeUndefined();
  expect(stateOf(store.get("wf-step-unheard"))).toBe("answered");
  const postponed = cli(["later", "wf-step-unheard", "--until", until]);
  expect(postponed.code).toBe(0);
  const later = store.get("wf-step-unheard");
  expect(stateOf(later)).toBe("later");
  expect(later.later).toMatchObject({ until, words: "yarın yapıcam" });
  expect(stateOf(later, until)).toBe("open");
});
