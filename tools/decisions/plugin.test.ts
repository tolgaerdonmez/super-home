import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unreported } from "./report.ts";
import { asks } from "./spoken.ts";
import { STEP, Store, today } from "./store.ts";

let home: string, store: Store;
const TASK = "[T3 Code: the agent in T3 thread \"BOSS\" sent this message, not the user.]\n\nYou are a worker.";
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-"));
  fs.mkdirSync(path.join(home, "agents/main"), { recursive: true });
  fs.symlinkSync(path.resolve(import.meta.dir, "../../orchestrators"), path.join(home, "orchestrators"));
  fs.writeFileSync(path.join(home, "agents/main/role.md"), "x");
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "## job\n- status: running\n");
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: build it" } } }));
  store = new Store(home);
});
afterEach(() => fs.rmSync(home, { recursive: true }));

const run = (command: string[], thread: string, input = "", env = {}) => {
  const done = Bun.spawnSync(command, { env: { ...process.env, DECISIONS_HOME: home, T3CODE_THREAD_ID: thread, ...env }, stdin: Buffer.from(input) });
  return { code: done.exitCode, out: done.stdout.toString(), err: done.stderr.toString() };
};
const hook = (event: string, input: object | string, thread = "W") => run(["bun", path.join(import.meta.dir, "hook.ts"), event], thread, typeof input === "string" ? input : JSON.stringify(input));
/** Ends a turn that began a minute ago with `said`. */
function stop(text: string, { said = TASK, sent = [] as string[], thread = "W", more = {} } = {}) {
  const at = new Date(Date.now() - 60_000).toISOString(), file = path.join(home, "session.jsonl");
  const lines = [{ type: "user", timestamp: at, message: { content: said } },
    ...sent.map((message) => ({ type: "assistant", timestamp: at, message: { content: [{ type: "tool_use", name: "mcp__t3-code__t3_thread_send", input: { threadId: "BOSS", message } }] } }))];
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return hook("stop", { transcript_path: file, last_assistant_message: text, stop_hook_active: false, ...more }, thread);
}
const card = (thread = "W") => store.ask({ id: "send-it", agent: "main", task: "job", question: "Send it?", why: "Ready.", options: STEP, recommended: null, step: true, asked: today(), asker: { runtime: "t3code", address: { thread } } });

test("a worker starts with one canonical prompt, and the command says its own name", () => {
  const dir = path.resolve(import.meta.dir), canonical = fs.readFileSync(path.join(dir, "AGENT.md"), "utf8");
  expect(fs.realpathSync(path.join(dir, "WORKER.md"))).toBe(fs.realpathSync(path.join(dir, "AGENT.md")));
  expect(fs.readFileSync(path.join(dir, "WORKER.md"), "utf8")).toBe(canonical);
  expect(hook("start", {}).out.trim()).toBe(canonical.trim());
  expect(canonical).toContain("## Rich decision brief");
  expect(canonical).toContain("Chat-ending shortcut only for simple choices");
  const help = run([path.join(import.meta.dir, "bin/decisions"), "ask", "--help"], "W", "", { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` });
  expect(help.code).toBe(0);
  expect(help.out).toContain("usage: decisions ask");
  expect(help.out).toContain("AGENT.md");
  expect(help.out).not.toContain("--why is the full decision brief");
});

test("an answer the worker knows and has not carried out stops it once", () => {
  card();
  expect(stop("Done.").code).toBe(0);
  store.answer("send-it", "done", "yaptım", "screen");
  expect(stop("Done.").code).toBe(0); // not delivered yet: it comes as the next message
  store.heard("send-it", store.get("send-it").answer!.when, false);
  const first = stop("Done.");
  expect(first.code).toBe(2);
  expect(first.err).toContain("send-it");
  expect(stop("Done.").code).toBe(0);
});

test("what the user writes under a card is answered there", () => {
  card();
  store.say("send-it", "user", "Neden?");
  store.heard("send-it", store.get("send-it").thread!.at(-1)!.when, false);
  expect(stop("Done.").err).toContain("decisions say");
});

test("another thread's card is none of its business", () => {
  card("OTHER");
  store.answer("send-it", "done", "", "screen");
  store.heard("send-it", store.get("send-it").answer!.when, false);
  expect(stop("Done.").code).toBe(0);
});

test("an ask without a card stops a worker once", () => {
  const text = "Sayfa hazır. Metne AP Precalculus eklensin mi?";
  expect(stop(text).err).toContain("decisions ask");
  expect(stop(text).code).toBe(0);
});

test("no stop for asks that are not the user's, or that the user is reading", () => {
  expect(stop("Metne eklensin mi?", { said: '[T3 Code: the agent in T3 thread "PEER" sent this message, not the user.] merge?' }).code).toBe(0);
  expect(stop("Metne eklensin mi?", { said: '[T3 Code: this came through its tools.]\n\n[T3 Code: the agent in T3 thread "PEER" sent this message, not the user.] merge?' }).code).toBe(0);
  expect(stop("Metne eklensin mi?", { said: "bakar mısın" }).code).toBe(0);
  expect(asks("Metin Cengiz'in onayını bekliyor.")).toEqual([]);
  expect(asks("Onayını bekliyorum.")).toHaveLength(1);
});

test("a report without the user's choices stops the worker, but only when it reports", () => {
  const file = path.join(home, "tmp/job/report.md"), sent = [`job: done. Report: ${file}`];
  expect(stop("Done.", { sent }).code).toBe(0); // no report file
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "# Job\n");
  expect(stop("Half way.").code).toBe(0);
  expect(stop("Done.", { sent }).err).toContain("Chosen for the user");
  fs.writeFileSync(file, "# Job\n## Chosen for the user\nNone: only tests were changed.\n");
  expect(stop("Done.", { sent }).code).toBe(0);
  fs.writeFileSync(file, "# Job\n");
  fs.utimesSync(file, 0, 0);
  expect(stop("Done.", { sent }).code).toBe(0); // an old report
});

test("the list in a report", () => {
  const list = (body: string) => unreported(`# R\n## 3. Chosen for the user\n${body}\n## Next\n- other`, ["round-corners"]);
  expect(list("- round corners; card `round-corners`\n- blue; told 14:20")).toBeNull();
  expect(list("- round corners; card `round-corners-2`")).toContain("never saw");
  expect(list("")).toContain("empty");
  expect(list("None.")).toContain("empty");
  expect(list("None: nothing he can see was changed.")).toBeNull();
});

test("nobody else is stopped, and never twice in a turn", () => {
  const text = "Metne eklensin mi?";
  expect(stop(text, { thread: "BOSS" }).code).toBe(0);
  expect(stop(text, { thread: "stranger" }).code).toBe(0);
  expect(stop(text, { more: { stop_hook_active: true } }).code).toBe(0);
});

test("a broken check lets the worker end its turn", () => {
  expect(hook("stop", "not json").code).toBe(0);
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), "{");
  expect(stop("Metne eklensin mi?").code).toBe(0);
});
