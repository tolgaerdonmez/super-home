/** Runs the superagents' list file as T3 Code's worker would, without a browser: `t3` stands beside it, each time fresh. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ListControl, ListItem, ThreadInfo } from "../.forge/shared/protocol.ts";
export { readAnswer } from "../.forge/host/list/arrange.ts";

interface Asked { teams: unknown; threads: readonly Partial<ThreadInfo>[]; /** What it was asked before, in turn. */ before?: readonly (readonly Partial<ThreadInfo>[])[]; view?: object; rows?: unknown; figures?: unknown; language?: string }
export async function asked(own: string, { teams, threads, before = [], view = {}, rows, figures, language = "en" }: Asked): Promise<{ items: ListItem[]; controls: ListControl[]; jumps: string[] }> {
  // A copy, because a module is loaded once per address.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "rows-")), topics = new Map<string, (value: unknown) => void>();
  fs.cpSync(own, folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "package.json"), '{"type":"module"}');
  (globalThis as any).t3 = { api: 1, language, refresh() {}, on: (topic: string, watch: (value: unknown) => void) => { topics.set(topic, watch); } };
  try {
    const { default: mod } = await import(pathToFileURL(path.join(folder, "threads.js")).href);
    topics.get("teams")!(teams);
    if (figures !== undefined) topics.get("figures")!(figures);
    if (rows !== undefined) topics.get("rows")!(rows);
    for (const earlier of before) mod.list(earlier, view);
    // As plain data, the way it reaches the host.
    const items = mod.list(threads, view), jumps = typeof mod.jumps === "function" ? mod.jumps(threads, view) : [];
    return JSON.parse(JSON.stringify({ items, controls: mod.controls, jumps }));
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
}
