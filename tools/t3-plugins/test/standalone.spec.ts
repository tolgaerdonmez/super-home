// Verifies superagents standalone mode: needs-setup onboarding, decisions off, and T3 parent fallback grouping.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test as base, world } from "../.forge/tests/support/desk.ts";

const HOME = path.resolve(import.meta.dirname, "../../..");
const MOD_DIR = path.join(HOME, "orchestrators/t3/mods/superagents");
const test = base.extend({ mods: [[], { option: true }], thread: "login" });

function writeJson(root: string, rel: string, data: unknown) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

test("needs-setup shows onboarding prompt on desktop page and leaves thread list intact", async ({ desk, t3 }) => {
  fs.cpSync(MOD_DIR, path.join(desk.own, "superagents"), { recursive: true });
  await t3.page.getByRole("button", { name: /Superagents/ }).first().click();
  const page = t3.frame("page", "superagents");
  await expect(page.locator("#onboarding-prompt")).toBeVisible();
  await expect(page.locator("#onboarding-prompt")).toHaveValue(/tolgaerdonmez\/super-home/);
  await expect(page.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  await expect(t3.row("alpha")).toBeVisible();
});

test("decisions:false hides decision counts even when decisions/ files exist", async ({ desk, t3 }) => {
  const root = path.join(desk.home, "home-copy"), { threads } = world();
  writeJson(root, "agents/main/threads.json", { active: { id: `t3:${threads.alpha}` }, workers: {} });
  writeJson(root, "agents/main/decisions/card-1.json", {
    id: "card-1", agent: "main", task: "t", question: "Hidden?", why: "Off", options: [], recommended: null, asked: "2026-12-25",
  });
  desk.data("superagents", "settings.json", { home: root, decisions: false, autoGroupByParent: true, onboarded: true });
  fs.cpSync(MOD_DIR, path.join(desk.own, "superagents"), { recursive: true });
  const btn = t3.page.getByRole("button", { name: /Superagents/ }).first();
  await btn.click();
  const page = t3.frame("page", "superagents");
  await expect(page.locator('[data-of="main"]')).toBeVisible();
  await expect(page.locator('[data-of="main"] .count')).toBeHidden();
  await expect(btn).not.toContainText("1");
});

test("server merges T3 parent child threads when autoGroupByParent is true and skips when false", async () => {
  const loaded = await import(pathToFileURL(path.join(MOD_DIR, "server.js")).href) as { default: Function };
  const startServer = typeof loaded.default === "function" ? loaded.default : (loaded as unknown as { default: { default: Function } }).default.default;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "standalone-srv-"));
  try {
    const dataDir = path.join(tmp, "data"), homeDir = path.join(tmp, "home");
    fs.mkdirSync(dataDir, { recursive: true });
    writeJson(homeDir, "agents/main/threads.json", { active: { id: "t3:lead-1" }, workers: {} });
    writeJson(dataDir, "settings.json", { home: homeDir, decisions: false, autoGroupByParent: true, onboarded: true });
    const sent: Record<string, unknown> = {};
    let pushThreads: ((list: unknown[]) => void) | null = null;
    const rpc = startServer({
      dataDir,
      send: (topic: string, value: unknown) => { sent[topic] = value; },
      watch: (_dir: string, fn: () => void) => fn(),
      threads: (fn: (list: unknown[]) => void) => { pushThreads = fn; },
      status: (value: unknown) => { sent.status = value; },
    });
    pushThreads!([
      { id: "env:lead-1", threadId: "lead-1", title: "Main", status: "idle", section: "active", parent: null },
      { id: "env:child-1", threadId: "child-1", title: "Worker", status: "working", section: "active", parent: "env:lead-1" },
    ]);
    expect((sent.teams as Array<{ workers: string[] }>)[0]!.workers).toContain("child-1");
    expect((sent.busy as string[])).toContain("lead-1");
    expect((sent.setup as { decisionsActive: boolean }).decisionsActive).toBe(false);
    rpc.config({ autoGroupByParent: false });
    expect((sent.teams as Array<{ workers: string[] }>)[0]!.workers).toEqual([]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
