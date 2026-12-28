import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Orchestrator } from "../orchestrator.ts";

function command(): string {
  const own = path.join(process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"), "bin", "t3");
  return fs.existsSync(own) ? own : "t3";
}

export default {
  name: "t3workflow",
  whereAmI: () => null,
  presence: async () => "free" as const,
  async send({ run, wait }, text) {
    const payload = JSON.parse(text) as { id?: unknown; when?: unknown };
    if (typeof payload?.id !== "string" || typeof payload.when !== "string") throw new Error("workflow signal needs an id and a when");
    const signal = JSON.stringify(payload);
    const child = Bun.spawn([command(), "workflow", "signal", signal, "--run", run!, "--wait", wait!, "--id", `decisions:${payload.id}:${payload.when}`], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 20_000, env: process.env });
    const [out, error] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
    const code = await child.exited;
    if (code !== 0) throw new Error((error.trim() || out.trim() || `t3 workflow signal exited with ${code}`).slice(0, 300));
  },
} satisfies Orchestrator;
