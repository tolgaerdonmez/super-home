// T3 Code, through its `t3 thread` command. It works from outside any thread too, but is not on the PATH there.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Orchestrator } from "../orchestrator.ts";

function command(): string {
  const own = path.join(process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"), "bin", "t3");
  return fs.existsSync(own) ? own : "t3";
}

async function t3(args: string[], input = ""): Promise<{ ok: boolean; out: string; error: string }> {
  const run = Bun.spawn([command(), "thread", ...args], { stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", timeout: 20_000 });
  const [out, error] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
  return { ok: (await run.exited) === 0, out, error: error.trim() || out.trim() };
}

export default {
  name: "t3code",
  whereAmI: (env) => (env.T3CODE_THREAD_ID ? { thread: env.T3CODE_THREAD_ID } : null),
  async presence({ thread }) {
    const { ok, out, error } = await t3(["show", thread!, "--messages", "1", "--json"]);
    if (!ok) {
      if (/no longer available/i.test(error)) return "closed";
      throw new Error(error.slice(0, 300));
    }
    const shown = JSON.parse(out);
    const t = shown.thread ?? shown;
    if (typeof t.status !== "string") throw new Error("`t3 thread show` answered without a status");
    // Settled is not closed: T3 Code settles a quiet thread by itself after 7 days, and a message opens it again.
    if (t.archived) return "closed";
    // A message would be taken as the answer to the question the thread asks right now.
    if (t.pendingRequestCount > 0 || t.waitingForInput) return "asking";
    return ["preparing", "queued", "starting", "running", "waiting"].includes(t.status) ? "busy" : "free";
  },
  async link({ thread }) {
    const { ok, out } = await t3(["show", thread!, "--messages", "1", "--json"]);
    const link = ok ? JSON.parse(out).thread?.link : null;
    return typeof link === "string" && link.startsWith("https://") ? link : null;
  },
  async send({ thread }, text) {
    const { ok, error } = await t3(["send", thread!, "-"], text);
    if (!ok) throw new Error(error.slice(0, 300));
  },
} satisfies Orchestrator;
