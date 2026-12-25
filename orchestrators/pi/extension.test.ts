import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import homePiExtension, { writeClaudeTranscript } from "./extension.ts";
import { lastTurn } from "../../tools/decisions/turn.ts";

const REAL = path.resolve(import.meta.dir, "../..");
const cleanups: Array<() => void> = [];
const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = ["HOME_REPO_ROOT", "DECISIONS_HOME", "T3CODE_HOME", "T3CODE_THREAD_ID", "PATH"];

function saveEnv() {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
}
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k]!;
  }
  while (cleanups.length) {
    try { cleanups.pop()!(); } catch {}
  }
});

function cp(src: string, dst: string) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function git(cwd: string, ...args: string[]) {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
}

function makeFixture(opts: { activeThread?: string; workers?: Record<string, { task: string }> } = {}) {
  saveEnv();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "home-pi-test-"));
  const home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));

  cp(path.join(REAL, "hooks/home.py"), path.join(home, "hooks/home.py"));
  cp(path.join(REAL, "orchestrators/orchestrator.ts"), path.join(home, "orchestrators/orchestrator.ts"));
  cp(path.join(REAL, "orchestrators/t3/orchestrator.ts"), path.join(home, "orchestrators/t3/orchestrator.ts"));
  cp(path.join(REAL, "orchestrators/t3.md"), path.join(home, "orchestrators/t3.md"));
  cp(path.join(REAL, "tools/decisions/bin/decisions"), path.join(home, "tools/decisions/bin/decisions"));
  fs.chmodSync(path.join(home, "tools/decisions/bin/decisions"), 0o755);
  for (const f of ["cli.ts", "store.ts", "check.ts", "hook.ts", "deliver.ts", "last-message.ts", "spoken.ts", "turn.ts", "report.ts", "spots.ts", "message-card.ts", "WORKER.md", "AGENT.md"]) {
    cp(path.join(REAL, "tools/decisions", f), path.join(home, "tools/decisions", f));
  }
  fs.symlinkSync(path.join(REAL, "tools/decisions/node_modules"), path.join(home, "tools/decisions/node_modules"));

  fs.mkdirSync(path.join(home, "agents/main/decisions"), { recursive: true });
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({
    active: opts.activeThread ? { id: `t3:${opts.activeThread}`, machine: "test", since: new Date().toISOString() } : null,
    retired: [], workers: opts.workers ?? {}, settled: {},
  }));
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "# Backlog\n");
  fs.writeFileSync(path.join(home, "agents/main/custom.md"), "");
  fs.writeFileSync(path.join(home, "agents/main/role.md"), "# Main role body\nYou coordinate.\n");
  fs.writeFileSync(path.join(home, "agents/main/notes.md"), "Notes here.\n");
  fs.writeFileSync(path.join(home, "USER.md"), "User prefs.\n");
  fs.writeFileSync(path.join(home, "MEMORY.md"), "Memory.\n");
  fs.writeFileSync(path.join(home, "orchestrators/t3/local.json"), JSON.stringify({ homeProjectId: "home-proj" }));
  fs.writeFileSync(path.join(home, ".gitignore"), "node_modules/\n");

  const t3home = path.join(root, "t3home");
  fs.mkdirSync(path.join(t3home, "userdata"), { recursive: true });
  fs.writeFileSync(path.join(t3home, "userdata/settings.json"), JSON.stringify({
    providerInstances: {
      homeWorker: { driver: "claudeAgent" },
      homePi: { driver: "pi" },
      pi: { driver: "pi" },
      codex: { driver: "codex" },
    },
  }));

  git(home, "init", "-q", "-b", "main");
  git(home, "config", "user.name", "t");
  git(home, "config", "user.email", "t@t");
  git(home, "config", "commit.gpgsign", "false");
  git(home, "add", ".");
  git(home, "commit", "-q", "-m", "init");

  process.env.HOME_REPO_ROOT = home;
  process.env.DECISIONS_HOME = home;
  process.env.T3CODE_HOME = t3home;
  return { home, root, t3home };
}

function mockPi(tools: string[]) {
  const handlers = new Map<string, Array<(ev: any, ctx: any) => any>>();
  let active = tools.slice();
  const all = tools.map((name) => ({ name }));
  const pi = {
    on(name: string, fn: any) {
      handlers.set(name, [...(handlers.get(name) ?? []), fn]);
    },
    getAllTools: () => all,
    getActiveTools: () => active.slice(),
    setActiveTools(next: string[]) {
      active = next.filter((n) => tools.includes(n));
    },
    async emit(name: string, ev: any, ctx: any) {
      let out: any = undefined;
      let current = { ...ev };
      for (const fn of handlers.get(name) ?? []) {
        const r = await fn(current, ctx);
        if (r === undefined) continue;
        out = r;
        if (name === "before_agent_start" && r.systemPrompt) current = { ...current, systemPrompt: r.systemPrompt };
      }
      return out;
    },
  };
  return { pi, active: () => active };
}

const ALL_TOOLS = [
  "bash", "read", "edit", "write", "tool_search",
  "mcp__t3-code__delegate_task", "mcp__t3-code__t3_thread_launch", "mcp__t3-code__t3_thread_send",
  "mcp__t3-code__t3_thread_read", "mcp__t3-code__t3_thread_organize", "mcp__t3-code__orchestrator_capabilities",
];

function mockCtx(branch: any[] = [], sessionId = "sess-1") {
  return {
    signal: undefined,
    hasUI: false,
    ui: { notify() {} },
    sessionManager: { getBranch: () => branch, getSessionId: () => sessionId },
  };
}

test("an unrelated Pi thread is not touched", async () => {
  makeFixture({ activeThread: "OTHER-SUPER" });
  process.env.T3CODE_THREAD_ID = "UNRELATED-1";
  const { pi } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  const ctx = mockCtx();
  await pi.emit("session_start", {}, ctx);
  expect(await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, ctx)).toBeUndefined();
  expect(await pi.emit("tool_call", { toolName: "mcp__t3-code__t3_thread_send", input: { threadId: "Z", message: "x" } }, ctx)).toBeUndefined();
  expect(await pi.emit("agent_before_settle", { entries: [] }, ctx)).toBeUndefined();
});

test("superagent gets decisions on PATH, role context and deferred T3 tools active", async () => {
  makeFixture({ activeThread: "SUPER-1" });
  process.env.T3CODE_THREAD_ID = "SUPER-1";
  const { pi, active } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  const ctx = mockCtx();
  await pi.emit("session_start", {}, ctx);
  expect(process.env.PATH!.split(path.delimiter)).toContain(path.join(process.env.HOME_REPO_ROOT!, "tools/decisions/bin"));
  const found = spawnSync("sh", ["-c", "command -v decisions"], { env: process.env, encoding: "utf8" }).stdout.trim();
  expect(found).toBe(path.join(process.env.HOME_REPO_ROOT!, "tools/decisions/bin/decisions"));

  const res = await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, ctx);
  expect(active()).toContain("mcp__t3-code__t3_thread_launch");
  expect(active()).toContain("mcp__t3-code__t3_thread_send");
  expect(res.systemPrompt).toContain("# Main role body");
  expect(res.systemPrompt).toContain("Running on Pi");
});

test("pre-tool blocks threads the superagent does not own and allows its own workers", async () => {
  makeFixture({ activeThread: "SUPER-1" });
  process.env.T3CODE_THREAD_ID = "SUPER-1";
  const { pi } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  await pi.emit("session_start", {}, mockCtx());
  const blocked = await pi.emit("tool_call", { toolName: "mcp__t3-code__t3_thread_send", input: { threadId: "STRANGER", message: "hi" } }, mockCtx());
  expect(blocked?.block).toBe(true);
  expect(blocked.reason).toContain("not yours");
});

test("post-tool records launched workers into threads.json and settle moves them out", async () => {
  makeFixture({ activeThread: "SUPER-1" });
  process.env.T3CODE_THREAD_ID = "SUPER-1";
  const { pi } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  await pi.emit("session_start", {}, mockCtx());

  const launchGiven = { title: "t3-plugins: demo work", projectId: "proj-x", message: "brief" };
  const launchResult = await pi.emit("tool_result", {
    toolName: "mcp__t3-code__t3_thread_launch", input: launchGiven, isError: false,
    content: [{ type: "text", text: JSON.stringify({ threadId: "W-42" }) }],
  }, mockCtx());
  expect(launchResult).toBeUndefined();
  const tjson = () => JSON.parse(fs.readFileSync(path.join(process.env.HOME_REPO_ROOT!, "agents/main/threads.json"), "utf8"));
  expect(tjson().workers["W-42"]).toBeTruthy();

  // Settle refuses while the report with "Chosen for the user" is missing, and passes once present.
  const preSettle = await pi.emit("tool_call", { toolName: "mcp__t3-code__t3_thread_organize", input: { threadId: "W-42", action: "settle" } }, mockCtx());
  expect(preSettle?.block).toBe(true);
  expect(preSettle.reason).toContain("report.md");

  const reportDir = path.join(process.env.HOME_REPO_ROOT!, "tmp/t3-plugins");
  fs.mkdirSync(reportDir, { recursive: true });
  fs.writeFileSync(path.join(reportDir, "report.md"), "# Report\n\n## Chosen for the user\nNone: nothing needed from the user in this test run\n");
  const preOk = await pi.emit("tool_call", { toolName: "mcp__t3-code__t3_thread_organize", input: { threadId: "W-42", action: "settle" } }, mockCtx());
  expect(preOk).toBeUndefined();
  await pi.emit("tool_result", { toolName: "mcp__t3-code__t3_thread_organize", input: { threadId: "W-42", action: "settle" }, content: [] }, mockCtx());
  expect(tjson().workers["W-42"]).toBeUndefined();
  expect(tjson().settled["W-42"]).toBeTruthy();
});

test("Claude-format transcript from Pi branch feeds turn.ts lastTurn", () => {
  const t0 = Date.parse("2026-12-24T10:00:00.000Z");
  const branch = [
    { type: "message", timestamp: new Date(t0 - 60_000).toISOString(), message: { role: "user", content: [{ type: "text", text: "old question" }] } },
    { type: "message", timestamp: new Date(t0).toISOString(), message: { role: "user", content: [{ type: "text", text: "Please look at Kanban" }] } },
    { type: "message", timestamp: new Date(t0 + 10_000).toISOString(), message: { role: "assistant", content: [
      { type: "toolCall", name: "mcp__t3-code__t3_thread_send", arguments: { threadId: "X", message: "here is report.md for you" } },
    ] } },
    { type: "message", timestamp: new Date(t0 + 15_000).toISOString(), message: { role: "toolResult", content: [{ type: "text", text: "ok" }] } },
    { type: "custom_message", timestamp: new Date(t0 + 16_000).toISOString(), content: "Stop hook: reminder" },
  ];
  const file = writeClaudeTranscript(mockCtx(branch));
  try {
    const turn = lastTurn(file);
    expect(turn).not.toBeNull();
    expect(turn!.said).toBe("Please look at Kanban");
    expect(turn!.start).toBe(t0);
    expect(turn!.live).toBe(true);
    expect(turn!.sent).toEqual(["here is report.md for you"]);
  } finally {
    fs.unlinkSync(file);
  }
});

test("stop hook flags unsaved files and asks without cards, once per turn, and allows next user turn", async () => {
  makeFixture({ activeThread: "SUPER-1" });
  process.env.T3CODE_THREAD_ID = "SUPER-1";
  const { pi } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  const branch = [
    { type: "message", timestamp: new Date(Date.now() - 5000).toISOString(), message: { role: "user", content: [{ type: "text", text: "choose for me" }] } },
  ];
  const ctx = mockCtx(branch);

  // Unsaved file alone blocks Stop once.
  fs.writeFileSync(path.join(process.env.HOME_REPO_ROOT!, "agents/main/notes.md"), "dirty edit\n");
  const first = await pi.emit("agent_before_settle", { entries: [] }, ctx);
  expect(first?.continue).toBe(true);
  expect(JSON.stringify(first.entries)).toContain("Unsaved changes");
  const second = await pi.emit("agent_before_settle", { entries: first.entries }, ctx);
  expect(second).toBeUndefined();

  // New user turn resets the once-per-turn guard; committing clears unsaved-files problem.
  git(process.env.HOME_REPO_ROOT!, "add", "agents/main/notes.md");
  git(process.env.HOME_REPO_ROOT!, "commit", "-q", "-m", "notes");
  await pi.emit("input", { source: "rpc" }, ctx);
  await pi.emit("before_agent_start", { systemPrompt: "B", messageType: "user" }, ctx);

  // Assistant asks without a card on an AUTOMATIC wake (worker/scheduled turn where the user is not reading chat live).
  const autoBranch = [{ type: "message", timestamp: new Date(Date.now() - 3000).toISOString(), message: { role: "user", content: [{ type: "text", text: "[Karar kutusu] answer from user" }] } }];
  const b2 = [...autoBranch, { type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "I need your decision on this." }] } }];
  const third = await pi.emit("agent_before_settle", { entries: [] }, mockCtx(b2));
  expect(third?.continue).toBe(true);
  expect(JSON.stringify(third.entries)).toContain("no card");
  const fourth = await pi.emit("agent_before_settle", { entries: third.entries }, mockCtx(b2));
  expect(fourth).toBeUndefined();
});

test("worker gets WORKER.md and decisions stop checks (unapplied answer stops once)", async () => {
  const { home } = makeFixture({ activeThread: "SUPER-1", workers: { "WORKER-7": { task: "t3-plugins: worker job" } } });
  process.env.T3CODE_THREAD_ID = "WORKER-7";
  const when = new Date(Date.now() - 120_000).toISOString();
  fs.writeFileSync(path.join(home, "agents/main/decisions/card-w1.json"), JSON.stringify({
    id: "card-w1", agent: "main", task: "t3-plugins", question: "Which way?", why: "test", options: [{ id: "a", label: "A" }], recommended: "a",
    asked: "2026-12-24",
    asker: { runtime: "t3code", address: { thread: "WORKER-7" } },
    answer: { option: "a", words: "", via: "screen", when },
    heard: { until: when, boss: false },
  }));
  git(home, "add", ".");
  git(home, "commit", "-q", "-m", "card");

  const { pi, active } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  const ctx = mockCtx();
  await pi.emit("session_start", {}, ctx);
  const res = await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, ctx);
  expect(active()).toContain("mcp__t3-code__t3_thread_send");
  expect(res.systemPrompt).toContain("decisions");

  const first = await pi.emit("agent_before_settle", { entries: [] }, ctx);
  expect(first?.continue).toBe(true);
  expect(JSON.stringify(first.entries)).toContain("card-w1");
  expect(JSON.stringify(first.entries)).toContain("apply");
  const second = await pi.emit("agent_before_settle", { entries: first.entries }, ctx);
  expect(second).toBeUndefined();

  // Once applied, stop passes cleanly on a new turn.
  const cardPath = path.join(home, "agents/main/decisions/card-w1.json");
  const card = JSON.parse(fs.readFileSync(cardPath, "utf8"));
  card.applied = { result: "done", when: new Date().toISOString() };
  fs.writeFileSync(cardPath, JSON.stringify(card));
  await pi.emit("input", { source: "rpc" }, ctx);
  await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, ctx);
  const afterApply = await pi.emit("agent_before_settle", { entries: [] }, ctx);
  expect(afterApply).toBeUndefined();
});

test("loading the extension twice on the same pi instance registers hooks only once", () => {
  makeFixture({ activeThread: "SUPER-1" });
  process.env.T3CODE_THREAD_ID = "SUPER-1";
  const { pi } = mockPi(ALL_TOOLS);
  let registrations = 0;
  const origOn = pi.on.bind(pi);
  (pi as any).on = (name: string, fn: any) => { registrations += 1; origOn(name, fn); };
  homePiExtension(pi);
  const first = registrations;
  homePiExtension(pi);
  expect(first).toBeGreaterThan(0);
  expect(registrations).toBe(first);
});

test("worker prompt names the exact Pi report tool, queue mode and home tmp report path", async () => {
  makeFixture({ activeThread: "SUPER-1", workers: { "WORKER-8": { task: "t3-plugins: real worker job" } } });
  process.env.T3CODE_THREAD_ID = "WORKER-8";
  const { home } = { home: process.env.HOME_REPO_ROOT! };
  const { pi, active } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  await pi.emit("session_start", {}, mockCtx());
  const res = await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, mockCtx());
  expect(active()).toContain("mcp__t3-code__t3_thread_send");
  expect(res.systemPrompt).toContain("mcp__t3-code__t3_thread_send");
  expect(res.systemPrompt).toContain('"queue"');
  expect(res.systemPrompt).toContain(`${home}/tmp/<task-slug>/report.md`);
});

test("worker registered in threads.json a moment after Pi starts is still recognized on first turn", async () => {
  const { home } = makeFixture({ activeThread: "SUPER-1", workers: {} });
  process.env.T3CODE_THREAD_ID = "WORKER-LATE";
  const { pi, active } = mockPi(ALL_TOOLS);
  homePiExtension(pi);
  const ctx = mockCtx();
  await pi.emit("session_start", {}, ctx);
  const timer = setTimeout(() => {
    const p = path.join(home, "agents/main/threads.json");
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    data.workers["WORKER-LATE"] = { task: "t3-plugins: late worker", since: new Date().toISOString() };
    fs.writeFileSync(p, JSON.stringify(data));
  }, 200);
  try {
    const res = await pi.emit("before_agent_start", { systemPrompt: "BASE", messageType: "user" }, ctx);
    expect(res.systemPrompt).toContain("Decisions that belong to the user");
    expect(active()).toContain("mcp__t3-code__t3_thread_send");
  } finally {
    clearTimeout(timer);
  }
});
