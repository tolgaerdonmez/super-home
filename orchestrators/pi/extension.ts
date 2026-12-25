/**
 * Brings home's rules to Pi the way .claude/settings.json and the decisions plugin bring them to Claude Code.
 *
 * Loads for threads recorded in agents/<name>/threads.json (as an active superagent or one of its workers).
 * Unrelated Pi sessions are untouched.
 *
 * - `decisions` is put on PATH.
 * - T3's deferred `mcp__t3-code__*` tools are activated so the model sees them without `tool_search`.
 * - Superagent: home.py's session-start context, pre-tool, post-tool and stop hooks run at Pi's boundaries.
 * - Worker (provider homePi, or any worker recorded in threads.json): WORKER.md is in the prompt and
 *   tools/decisions/hook.ts checks the end of its turn.
 *
 * Loaded in two ways:
 *   - home superagents: `.pi/extensions/home.ts` in home's root (auto-discovered from cwd).
 *   - home Pi workers in other folders: T3 provider instance `homePi` (`orchestrators/t3/settings.json`) passes
 *     --extension <home>/orchestrators/pi/extension.ts in launchArgs.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXT_DIR = path.dirname(fileURLToPath(import.meta.url));
const T3_PUBLIC = "mcp__t3-code__";
const T3_ALIAS = "mcp__t3_code__";

const SUPERAGENT_T3_TOOLS = [
  "t3_thread_launch", "t3_thread_send", "t3_thread_send_attachments", "t3_thread_read",
  "t3_thread_list", "t3_thread_search", "t3_thread_configure", "t3_thread_interrupt",
  "t3_thread_organize", "t3_thread_update", "t3_thread_wait", "t3_thread_handoff",
  "t3_thread_transfer", "t3_project_list", "t3_project_read", "t3_queue",
  "t3_pending_request", "schedule_task", "list_scheduled_tasks", "delete_scheduled_task",
  "run_scheduled_task_now", "request_secret",
];
const WORKER_T3_TOOLS = ["t3_thread_send", "t3_thread_read", "t3_thread_list"];
const POST_TOOL_NAMES = new Set(["t3_thread_launch", "delegate_task", "t3_thread_organize"]);

type Paths = { home: string; agents: string; decisions: string; homePy: string };
type ThreadInfo = { roleAgent?: string; workerAgent?: string; workerTask?: string };

function paths(): Paths {
  const home = path.resolve(process.env.HOME_REPO_ROOT || path.resolve(EXT_DIR, "..", ".."));
  return { home, agents: path.join(home, "agents"), decisions: path.join(home, "tools", "decisions"), homePy: path.join(home, "hooks", "home.py") };
}

function threadInfo(): ThreadInfo {
  const id = process.env.T3CODE_THREAD_ID;
  if (!id) return {};
  const { agents } = paths();
  let names: string[] = [];
  try { names = fs.readdirSync(agents); } catch { return {}; }
  for (const name of names) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(agents, name, "threads.json"), "utf8"));
      if (data?.active?.id === `t3:${id}`) return { roleAgent: name };
      const worker = data?.workers?.[id] ?? data?.settled?.[id];
      if (worker) return { workerAgent: name, workerTask: String(worker.task ?? "") };
    } catch { /* a folder without threads.json or mid-write */ }
  }
  return {};
}

function ensurePath() {
  const parts = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const extras = [path.join(paths().decisions, "bin"), path.join(os.homedir(), ".local/bin"), "/run/current-system/sw/bin"]
    .filter((dir) => fs.existsSync(dir) && !parts.includes(dir));
  process.env.PATH = [...extras, ...parts].join(path.delimiter);
}

function bunBin(): string {
  if (process.env.BUN_PATH) return process.env.BUN_PATH;
  const userProfile = path.join("/etc/profiles/per-user", os.userInfo().username, "bin", "bun");
  return fs.existsSync(userProfile) ? userProfile : "bun";
}

function runProc(cmd: string, args: string[], opts: { input: string; timeoutMs: number; signal?: AbortSignal }) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd: paths().home, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      resolve({ code: 127, stdout: "", stderr: String(error) });
      return;
    }
    let stdout = "", stderr = "", done = false;
    const finish = (code: number, extra = "") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr: stderr || extra });
    };
    const timer = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} finish(124, `timed out after ${opts.timeoutMs}ms`); }, opts.timeoutMs);
    const onAbort = () => { try { child.kill("SIGKILL"); } catch {} finish(130, "aborted"); };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (d) => { if (stdout.length < 4 << 20) stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { if (stderr.length < 4 << 20) stderr += d.toString("utf8"); });
    child.on("error", (e) => finish(127, e.message));
    child.on("close", (code) => finish(code ?? 1));
    try { child.stdin.end(opts.input); } catch { try { child.stdin.end(); } catch {} }
  });
}

function normalizeT3Tool(toolName: string): string {
  if (toolName.startsWith(T3_ALIAS)) return T3_PUBLIC + toolName.slice(T3_ALIAS.length);
  return toolName;
}

function toIso(value: unknown): string {
  if (typeof value === "string" && value) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? new Date().toISOString() : new Date(ms).toISOString();
  }
  if (typeof value === "number") return new Date(value).toISOString();
  return new Date().toISOString();
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((p: any) => p?.type === "text" && typeof p.text === "string").map((p: any) => p.text).join("\n");
}

function lastAssistantText(ctx: any): string {
  const branch = ctx?.sessionManager?.getBranch?.() ?? [];
  for (let i = branch.length - 1; i >= 0; i--) {
    const m = branch[i]?.message;
    if (branch[i]?.type === "message" && m?.role === "assistant") return textOf(m.content);
  }
  return "";
}

/** Writes the tail of Pi's branch in the Claude JSONL shape tools/decisions/turn.ts reads. */
export function writeClaudeTranscript(ctx: any): string {
  const branch = (ctx?.sessionManager?.getBranch?.() ?? []).slice(-400);
  const lines: string[] = [];
  for (const entry of branch) {
    const ts = toIso(entry?.timestamp ?? entry?.message?.timestamp);
    if (entry?.type === "custom_message" || entry?.type === "custom") {
      lines.push(JSON.stringify({ type: "user", isMeta: true, timestamp: ts, message: { content: "" } }));
      continue;
    }
    if (entry?.type !== "message") continue;
    const m = entry.message ?? {};
    if (m.role === "assistant") {
      const parts: any[] = [];
      for (const part of m.content ?? []) {
        if (part?.type === "text") parts.push({ type: "text", text: String(part.text ?? "") });
        else if (part?.type === "toolCall") parts.push({ type: "tool_use", name: String(part.name ?? ""), input: part.arguments ?? {} });
      }
      lines.push(JSON.stringify({ type: "assistant", timestamp: ts, message: { content: parts } }));
    } else if (m.role === "user") {
      lines.push(JSON.stringify({ type: "user", timestamp: ts, message: { content: textOf(m.content) } }));
    } else {
      lines.push(JSON.stringify({ type: "user", isMeta: true, timestamp: ts, message: { content: "" } }));
    }
  }
  const file = path.join(os.tmpdir(), `home-pi-transcript-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.jsonl`);
  fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });
  return file;
}

function activateTools(pi: any, bareNames: string[]) {
  if (typeof pi.getAllTools !== "function" || typeof pi.setActiveTools !== "function") return;
  const registered = new Set(pi.getAllTools().map((t: any) => t.name));
  const active = pi.getActiveTools();
  const next = [...active];
  for (const bare of bareNames) {
    const full = T3_PUBLIC + bare;
    if (registered.has(full) && !next.includes(full)) next.push(full);
  }
  if (next.length !== active.length) pi.setActiveTools(next);
}

const INSTALLED = Symbol.for("home.piExtension.installed");

export default function homePiExtension(pi: any) {
  // May be loaded both via --extension (homePi launchArgs) and via .pi/extensions/home.ts when cwd is inside home.
  const g = globalThis as any;
  if (!g[INSTALLED]) g[INSTALLED] = new WeakSet<object>();
  if (g[INSTALLED].has(pi)) return;
  g[INSTALLED].add(pi);
  let stopHookActive = false;
  let compactCount = 0;
  let roleCache = { key: "", text: "" };
  let workerRulesCache = "";
  let lateLookupDone = false;

  // A thread started with t3_thread_launch can reach Pi's first turn milliseconds before the superagent's
  // post-tool hook writes its id into threads.json. Retry briefly once per process so workers aren't missed.
  async function currentThreadInfo(): Promise<ThreadInfo> {
    const now = threadInfo();
    if (now.roleAgent || now.workerAgent || lateLookupDone || !process.env.T3CODE_THREAD_ID) return now;
    lateLookupDone = true;
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const next = threadInfo();
      if (next.roleAgent || next.workerAgent) return next;
    }
    return now;
  }

  pi.on("session_start", async () => {
    stopHookActive = false;
    compactCount = 0;
    roleCache = { key: "", text: "" };
    ensurePath();
    const info = threadInfo();
    if (info.roleAgent) activateTools(pi, SUPERAGENT_T3_TOOLS);
    else if (info.workerAgent) activateTools(pi, WORKER_T3_TOOLS);
  });

  pi.on("session_compact", async () => { compactCount += 1; });
  pi.on("model_select", async () => {
    const info = threadInfo();
    if (info.roleAgent) activateTools(pi, SUPERAGENT_T3_TOOLS);
    else if (info.workerAgent) activateTools(pi, WORKER_T3_TOOLS);
  });
  pi.on("session_tree", async () => {
    const info = threadInfo();
    if (info.roleAgent) activateTools(pi, SUPERAGENT_T3_TOOLS);
    else if (info.workerAgent) activateTools(pi, WORKER_T3_TOOLS);
  });
  pi.on("input", async (event: any) => { if (event?.source !== "extension") stopHookActive = false; });

  pi.on("before_agent_start", async (event: any, ctx: any) => {
    if (event?.messageType === "user") stopHookActive = false;
    const info = await currentThreadInfo();
    if (!info.roleAgent && !info.workerAgent) return undefined;
    ensurePath();
    const p = paths();

    if (info.roleAgent) {
      activateTools(pi, SUPERAGENT_T3_TOOLS);
      const mtime = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
      const key = [info.roleAgent, compactCount, mtime(path.join(p.agents, info.roleAgent, "backlog.md")), mtime(path.join(p.agents, info.roleAgent, "notes.md"))].join(":");
      if (roleCache.key !== key || !roleCache.text) {
        const res = await runProc("python3", [p.homePy, "hook", "session-start"], {
          input: JSON.stringify({ session_id: ctx?.sessionManager?.getSessionId?.() }), timeoutMs: 15_000,
        });
        roleCache = { key, text: res.stdout.trim() };
      }
      const piNote = [
        "## Running on Pi (home bridge active)",
        "You are on the Pi harness, not Claude Code. This extension runs home's hooks for you: `home.py` pre-tool on T3 MCP calls, post-tool on launch/delegate/settle, and `home.py hook stop` (inbox + backlog + unsaved files) when you try to end a turn.",
        "- Use the T3 MCP tools `mcp__t3-code__*` for threads. Never start, send to, or settle threads through shell `t3 thread` commands or direct curl to the T3 server: home's hooks cannot see shell calls.",
        "- `decisions` is on PATH (or `bun tools/decisions/cli.ts`).",
        "- Real work for Pi workers goes in worker THREADS via `t3_thread_launch` (`title` = `<task-slug>: ...` with a lowercase-hyphen slug that has a `## <task-slug>` entry in `backlog.md`, `modelSelection` = `{\"instanceId\":\"homePi\",\"model\":\"<provider>/<model>\"}`, non-home `projectId`, `workspaceStrategy` for code work — `startFromOrigin:false` with local `baseRef` or `existing_worktree` — `runtimeMode: \"full-access\"`, brief starting with `You are a worker.` and ending with the exact line from `orchestrators/t3.md` with real absolute home path). `delegate_task` on Pi is hook-blocked except for short `role: \"research\"` or `\"review\"` helpers; never run main implementation work as a `delegate_task` subagent. Claude workers use `homeWorker`. Plain `pi` is refused by home's pre-tool hook.",
      ].join("\n");
      return { systemPrompt: `${event.systemPrompt}\n\n${piNote}${roleCache.text ? "\n\n" + roleCache.text : ""}` };
    }

    activateTools(pi, WORKER_T3_TOOLS);
    if (!workerRulesCache) {
      try { workerRulesCache = fs.readFileSync(path.join(p.decisions, "WORKER.md"), "utf8").trim(); } catch { workerRulesCache = ""; }
    }
    const workerNote = [
      `You are a home worker running on Pi. \`decisions\` is on PATH (or run \`bun ${path.join(p.decisions, "cli.ts")}\`).`,
      `Report to your superagent with the MCP tool \`mcp__t3-code__t3_thread_send\` (already in your active tools): \`threadId\` = your superagent's thread id (at the end of your brief), \`mode: "queue"\`, and a message of at most 5 lines: task slug, result, what you need from it, report path.`,
      `Write your full report to \`${p.home}/tmp/<task-slug>/report.md\` (not inside your worktree): home's stop and settle checks look for that exact file and its \`## Chosen for the user\` section. Follow \`${p.home}/orchestrators/t3/brief.md\`.`,
      `When you ask the user with \`decisions ask\`, the card itself reaches them — do NOT also send the question via \`t3_thread_send\`. Their answer arrives here as a message starting with \`[Karar kutusu]\`; carry it out, then run \`decisions apply <id> --result "..."\`. Never start threads or subagents of your own.`,
    ].join("\n");
    return { systemPrompt: `${event.systemPrompt}\n\n${workerNote}${workerRulesCache ? "\n\n" + workerRulesCache : ""}` };
  });

  pi.on("tool_call", async (event: any, ctx: any) => {
    const tool = normalizeT3Tool(String(event?.toolName ?? ""));
    if (!tool.startsWith(T3_PUBLIC)) return undefined;
    ensurePath();
    const res = await runProc("python3", [paths().homePy, "hook", "pre-tool"], {
      input: JSON.stringify({ tool_name: tool, tool_input: event.input ?? {}, session_id: ctx?.sessionManager?.getSessionId?.() }),
      timeoutMs: 15_000, signal: ctx?.signal,
    });
    if (res.code === 2) return { block: true, reason: res.stderr.trim() || "Blocked by home.py pre-tool hook" };
    return undefined;
  });

  pi.on("tool_result", async (event: any, ctx: any) => {
    if (event?.isError) return undefined;
    const full = normalizeT3Tool(String(event?.toolName ?? ""));
    const bare = full.startsWith(T3_PUBLIC) ? full.slice(T3_PUBLIC.length) : full;
    if (!full.startsWith(T3_PUBLIC) || !POST_TOOL_NAMES.has(bare)) return undefined;
    const parsedTexts = (event.content ?? [])
      .filter((c: any) => c?.type === "text")
      .map((c: any) => { try { return JSON.parse(c.text); } catch { return c.text; } });
    const toolResponse: Record<string, unknown> = { content: parsedTexts };
    if (event.structuredContent !== undefined) toolResponse.structuredContent = event.structuredContent;
    const res = await runProc("python3", [paths().homePy, "hook", "post-tool"], {
      input: JSON.stringify({
        tool_name: full, tool_input: event.input ?? {}, tool_response: toolResponse,
        session_id: ctx?.sessionManager?.getSessionId?.(),
      }),
      timeoutMs: 15_000,
    });
    if (res.code === 2 && res.stderr.trim()) {
      return { content: [...(event.content ?? []), { type: "text", text: res.stderr.trim() }] };
    }
    return undefined;
  });

  pi.on("agent_before_settle", async (event: any, ctx: any) => {
    if (ctx?.signal?.aborted) return undefined;
    const info = threadInfo();
    if (!info.roleAgent && !info.workerAgent) return undefined;
    ensurePath();
    const p = paths();
    let transcript = "";
    try {
      transcript = writeClaudeTranscript(ctx);
      const payload = JSON.stringify({
        stop_hook_active: stopHookActive,
        last_assistant_message: lastAssistantText(ctx),
        transcript_path: transcript,
        session_id: ctx?.sessionManager?.getSessionId?.(),
      });
      const res = info.roleAgent
        ? await runProc("python3", [p.homePy, "hook", "stop"], { input: payload, timeoutMs: 30_000 })
        : await runProc(bunBin(), [path.join(p.decisions, "hook.ts"), "stop"], { input: payload, timeoutMs: 15_000 });
      if (res.code === 2 && !stopHookActive) {
        stopHookActive = true;
        const message = (res.stderr.trim() || res.stdout.trim() || "Home hook asked you to check before ending.").slice(0, 12_000);
        return {
          entries: [...event.entries, { type: "custom_message", customType: "home-stop-hook", content: message, display: false }],
          continue: true,
        };
      }
      if (res.code === 0 && res.stdout.trim().startsWith("{")) {
        try {
          const note = JSON.parse(res.stdout.trim().split("\n").pop()!).systemMessage;
          if (note && ctx?.hasUI) ctx.ui.notify(String(note), "info");
        } catch {}
      }
    } catch { /* a broken check never traps a turn */ } finally {
      if (transcript) { try { fs.unlinkSync(transcript); } catch {} }
    }
    return undefined;
  });
}
