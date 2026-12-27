// Closing a card from the T3 mod: Dismiss / Kapat sends nothing, confirms first, and the card leaves the inbox and window.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { FrameLocator, Locator } from "@playwright/test";
import { drawnFrame } from "./place.ts";
import { expect, test as base, world } from "../.forge/tests/support/desk.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
const decision = (id: string, agent: string, question: string, more: object = {}) => ({
  id, agent, task: "job", question, why: "Because.",
  options: [{ id: "yes", label: "Yes", detail: "A detail" }, { id: "no", label: "No" }], recommended: "yes", asked: "2030-01-01", ...more,
});
const asked = (thread: string) => ({ asker: { runtime: "quiet", address: { environment: world().environmentId, thread } } });

class Home {
  readonly root: string;
  #page: ChildProcess | null = null;
  url = "";
  constructor(root: string) { this.root = root; }
  write(file: string, value: unknown) { const target = path.join(this.root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value)); }
  read = (id: string, agent = "main") => JSON.parse(fs.readFileSync(path.join(this.root, `agents/${agent}/decisions/${id}.json`), "utf8"));
  team(agent: string, lead: string, workers: string[]) { this.write(`agents/${agent}/role.md`, "x"); this.write(`agents/${agent}/threads.json`, { active: { id: `t3:${lead}`, machine: "m", since: "2030-01-01" }, retired: [], workers: Object.fromEntries(workers.map((id) => [id, { task: "job: x", since: "2030-01-01" }])) }); }
  async start() {
    const page = spawn("bun", [path.join(import.meta.dirname, "page.ts"), this.root], { stdio: ["pipe", "pipe", "inherit"] });
    this.#page = page;
    this.url = `http://127.0.0.1:${await new Promise<string>((resolve, reject) => { page.stdout.once("data", (chunk) => resolve(String(chunk).trim())); page.once("exit", () => reject(new Error("The page stopped"))); })}`;
  }
  async stop() { const page = this.#page; this.#page = null; if (page?.exitCode === null) await new Promise((done) => { page.once("exit", done); page.kill(); }); }
}

export const test = base.extend<{ home: Home }>({
  mods: [[], { option: true }],
  home: [async ({ desk }, use) => {
    const home = new Home(path.join(desk.home, "home-copy")), { threads } = world();
    home.team("main", threads.alpha, [threads.alpha1]);
    home.write("agents/main/decisions/fire.json", decision("fire", "main", "Question fire?", { urgent: true, ...asked(threads.alpha) }));
    home.write("agents/main/decisions/colour.json", decision("colour", "main", "Question colour?", { due: "2030-01-05", ...asked(threads.alpha) }));
    await home.start();
    desk.data("decisions", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use(home);
    if (test.info().status !== test.info().expectedStatus) { const log = path.join(desk.home, "log/decisions.log"); if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8").slice(0, 1500)); }
    await home.stop();
  }, { auto: true }],
});

const unfold = async (panel: FrameLocator | Locator, text: string) => {
  const card = panel.locator(".card", { hasText: text }), row = panel.locator(".ask", { hasText: text });
  await expect(card).toBeAttached();
  if (await row.isVisible()) await row.click();
  await expect(card).toBeVisible();
  return card;
};

test.describe("dismissing a decision from the mod", () => {
  test("panel: confirmation, optional local note, no answer sent, card leaves the inbox", async ({ t3, home, page }) => {
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    await expect(t3.entry("decisions")).toContainText("2");
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), card = await unfold(panel, "Question colour?");
    await card.getByRole("button", { name: "Dismiss", exact: true }).click();
    const confirm = card.locator(".close-confirm");
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Nothing is sent to the agent; the card closes.");
    // Cancel leaves the card and record untouched.
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toHaveCount(0);
    await expect(card).toBeVisible();
    expect(home.read("colour").dismissed).toBeUndefined();
    // Confirm with the optional local note.
    await card.getByRole("button", { name: "Dismiss", exact: true }).click();
    await confirm.locator("input").fill("eski kaldı");
    await confirm.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(panel.locator(".card", { hasText: "Question colour?" })).toHaveCount(0);
    await expect(panel.locator(".ask", { hasText: "Question colour?" })).toHaveCount(0);
    await expect(t3.entry("decisions")).toContainText("1");
    const record = home.read("colour");
    expect(record.dismissed).toMatchObject({ why: "eski kaldı", when: expect.any(String) });
    expect(record.answer).toBeUndefined();
    expect(record.later).toBeUndefined();
    expect(wrong).toEqual([]);
  });

  test("focus window: dismissing the current card advances to the next and keeps filters and counts coherent", async ({ t3, home }) => {
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal"), list = inside.locator("#list");
    await expect(inside.locator("main h3")).toHaveText("Question fire?");
    await expect(inside.locator("#matches")).toHaveText("2 of 2");
    await expect(list.locator("li")).toHaveCount(2);
    await inside.locator("#agents").getByRole("button", { name: "main 2", exact: true }).click();
    await expect(inside.locator("#matches")).toHaveText("2 of 2");
    await inside.locator("main").getByRole("button", { name: "Dismiss", exact: true }).click();
    const confirm = inside.locator("main .close-confirm");
    await expect(confirm).toContainText("Nothing is sent to the agent; the card closes.");
    // Escape cancels without closing the window or changing the card.
    await t3.page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(inside.locator("main h3")).toHaveText("Question fire?");
    // Confirm on the current card: it disappears and the next one is shown.
    await inside.locator("main").getByRole("button", { name: "Dismiss", exact: true }).click();
    await inside.locator("main .close-confirm").getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(inside.locator("main h3")).toHaveText("Question colour?");
    await expect(list.locator("li")).toHaveCount(1);
    await expect(inside.locator("#matches")).toHaveText("1 of 1");
    await expect(inside.locator("#agents").getByRole("button", { name: "main 1", exact: true })).toBeVisible();
    const record = home.read("fire");
    expect(record.dismissed).toMatchObject({ when: expect.any(String) });
    expect(record.answer).toBeUndefined();
    expect(record.later).toBeUndefined();
  });
});
