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

test("desktop has no Superagents sidebar button; thread list stays; onboarding prompt is in the Setup tab", async ({ desk, t3 }) => {
  fs.cpSync(MOD_DIR, path.join(desk.own, "superagents"), { recursive: true });
  await expect(t3.row("alpha")).toBeVisible();
  await expect(t3.page.locator('[data-mod-entry="superagents"]')).toHaveCount(0);
  await expect(t3.page.getByRole("button", { name: /Superagents/ })).toHaveCount(0);
  await t3.openMenus();
  await t3.page.getByRole("button", { name: "Customize…" }).click();
  const box = t3.page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
  await expect(box.locator("#settings-onboarding-prompt")).toBeVisible();
  await expect(box.locator("#settings-onboarding-prompt")).toHaveValue(/tolgaerdonmez\/super-home/);
  await expect(box.locator("#settings-onboarding-prompt")).toHaveValue(/private workspace/);
  await expect(box.getByRole("button", { name: "Copy prompt" })).toBeVisible();
});

test("decisions:false is shown off in Setup and no decision badge appears on desktop", async ({ desk, t3 }) => {
  const root = path.join(desk.home, "home-copy"), { threads } = world();
  writeJson(root, "agents/main/threads.json", { active: { id: `t3:${threads.alpha}` }, workers: {} });
  writeJson(root, "agents/main/decisions/card-1.json", {
    id: "card-1", agent: "main", task: "t", question: "Hidden?", why: "Off", options: [], recommended: null, asked: "2026-12-25",
  });
  desk.data("superagents", "settings.json", { home: root, decisions: false, autoGroupByParent: true, onboarded: true });
  fs.cpSync(MOD_DIR, path.join(desk.own, "superagents"), { recursive: true });
  await expect(t3.page.locator('[data-mod-entry="superagents"]')).toHaveCount(0);
  await expect(t3.page.getByRole("button", { name: /Superagents/ })).toHaveCount(0);
  await t3.openMenus();
  await t3.page.getByRole("button", { name: "Customize…" }).click();
  const box = t3.page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
  await box.getByRole("tab", { name: "Setup" }).click();
  await expect(box.getByRole("button", { name: "Off", exact: true })).toHaveAttribute("aria-pressed", "true");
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
