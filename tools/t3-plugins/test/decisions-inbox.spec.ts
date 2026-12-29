// The decision inbox shows what waits: answered cards stay out of the open list, remain undoable for a while, and drop when settled.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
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
    home.write("agents/main/decisions/words.json", decision("words", "main", "Question words?", { options: [], recommended: null, ...asked(threads.alpha) }));
    await home.start();
    desk.data("decisions", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use(home);
    if (test.info().status !== test.info().expectedStatus) { const log = path.join(desk.home, "log/decisions.log"); if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8").slice(0, 1500)); }
    await home.stop();
  }, { auto: true }],
});

const unfold = async (panel: any, text: string) => {
  const card = panel.locator(".card", { hasText: text }), row = panel.locator(".ask", { hasText: text });
  await expect(card).toBeAttached();
  if (await row.isVisible()) await row.click();
  await expect(card).toBeVisible();
  return card;
};
const openRows = (panel: any) => panel.locator(".inbox:not(.done-list) > li");
const doneCards = (panel: any) => panel.locator(".inbox.done-list .card.done");

test.describe("the inbox keeps only what waits", () => {
  test("answered cards leave the open list, stay undoable, and drop when applied", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    await expect(openRows(panel)).toHaveCount(3);
    const card = await unfold(panel, "Question colour?");
    await card.getByRole("button", { name: /^Yes/ }).click();
    await card.getByRole("button", { name: /^Yes/ }).click();
    await expect(openRows(panel)).toHaveCount(2);
    await expect(panel.locator(".inbox:not(.done-list)")).not.toContainText("Question colour?");
    const done = doneCards(panel);
    await expect(done).toHaveCount(1);
    await expect(done).toContainText("Question colour?");
    await expect(done).toContainText("Yes");
    await expect(done.getByRole("button", { name: "Undo" })).toBeVisible();
    // The card stays out after the panel is opened again in the same session.
    await t3.page.getByRole("button", { name: "Close Decisions" }).click();
    await t3.entry("decisions").click();
    await expect(openRows(panel)).toHaveCount(2);
    await expect(doneCards(panel)).toHaveCount(0);
    // A card applied by its agent drops even without a reload.
    const words = await unfold(panel, "Question words?");
    await words.getByRole("textbox").fill("Blue");
    await words.getByRole("button", { name: "Send the decision" }).click();
    await expect(doneCards(panel)).toHaveCount(1);
    await expect(doneCards(panel)).toContainText("Question words?");
    const record = home.read("words");
    home.write("agents/main/decisions/words.json", { ...record, applied: { result: "done", when: new Date().toISOString() } });
    await expect(doneCards(panel)).toHaveCount(0);
    await expect(openRows(panel)).toHaveCount(1);
  });

  test("Undo brings the card back with what was chosen", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    const card = await unfold(panel, "Question colour?");
    await card.getByRole("button", { name: /^Yes/ }).click();
    await card.getByRole("button", { name: /^Yes/ }).click();
    await expect(doneCards(panel)).toHaveCount(1);
    await doneCards(panel).getByRole("button", { name: "Undo" }).click();
    await expect(openRows(panel)).toHaveCount(3);
    await expect(doneCards(panel)).toHaveCount(0);
    const back = await unfold(panel, "Question colour?");
    await expect(back.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "true");
    expect(home.read("colour").answer).toBeUndefined();
  });

  test("a postponed card stays undoable and is pruned when closed", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    const card = await unfold(panel, "Question colour?");
    await card.getByRole("button", { name: "Postpone" }).click();
    await card.getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(openRows(panel)).toHaveCount(2);
    await expect(doneCards(panel)).toContainText("Question colour?");
    await expect(doneCards(panel)).toContainText(/Postponed to/);
    const record = home.read("colour");
    home.write("agents/main/decisions/colour.json", { ...record, dismissed: { when: new Date().toISOString(), why: "old" } });
    await expect(doneCards(panel)).toHaveCount(0);
    await expect(openRows(panel)).toHaveCount(2);
  });

  test("a piled sessionStorage finished list self-cleans on load", async ({ t3, page }) => {
    const key = "decisions:view:v1:decisions:panel";
    await page.evaluate((key) => {
      const finished = Array.from({ length: 19 }, (_, i) => [`old-${i}`, { decision: { id: `old-${i}`, agent: "main", task: "job", question: `Old answered ${i}?`, why: "Old", options: [], recommended: null, asked: "2030-01-01", thread: [], files: [], images: 0, wording: "w" }, text: `Answer ${i}`, before: { option: null, picks: {}, words: "", notes: {} } }]);
      sessionStorage.setItem(key, JSON.stringify({
        drafts: [["old-0", { option: null, picks: {}, words: "stale", notes: {} }], ["colour", { option: null, picks: {}, words: "kept thought", notes: {} }]],
        finished,
        opened: ["old-0 x"],
      }));
    }, key);
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    await expect(openRows(panel)).toHaveCount(3);
    await expect(panel.locator(".card.done")).toHaveCount(0);
    await expect(panel.locator(".ask", { hasText: "Question colour?" })).toContainText("Not sent yet");
    await expect.poll(() => page.evaluate((key) => {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      return saved ? { hasFinished: "finished" in saved, drafts: (saved.drafts ?? []).map((one: [string, unknown]) => one[0]), opened: saved.opened ?? [] } : null;
    }, key)).toEqual({ hasFinished: false, drafts: ["colour"], opened: [] });
  });

  test("the focus window opens on Waiting, All keeps just-answered ones, and applied ones leave both", async ({ t3, home }) => {
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal"), list = inside.locator("#list"), status = inside.locator("#status");
    await expect(status.getByRole("button", { name: "Waiting", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(3);
    await inside.locator("main .answer").first().click();
    await inside.getByRole("button", { name: "Send the decision" }).click();
    await expect(inside.locator("main h3")).toHaveText("Question colour?");
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list).not.toContainText("Question fire?");
    await expect(inside.locator("#count")).toHaveText("Decisions 1 / 3");
    await status.getByRole("button", { name: "All", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(3);
    await expect(list).toContainText("Question fire?");
    await list.getByRole("button", { name: /Question fire\?/ }).click();
    await expect(inside.locator("main .card.done")).toContainText("Question fire?");
    await expect(inside.locator("main .card.done").getByRole("button", { name: "Undo" })).toBeVisible();
    const record = home.read("fire");
    home.write("agents/main/decisions/fire.json", { ...record, applied: { result: "done", when: new Date().toISOString() } });
    await expect(list.locator("li")).toHaveCount(2);
    await expect(inside.locator("main .card.done")).toHaveCount(0);
  });
});

test.describe("the standalone page keeps only what waits", () => {
  test("answered cards leave the open list, keep a compact undo, and drop when applied", async ({ home, browser }) => {
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } });
    const page = await context.newPage();
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    await page.goto(home.url);
    await expect(page.locator("main > .card:not(.done)")).toHaveCount(3);
    const card = page.locator("main > .card", { hasText: "Question colour?" });
    await card.locator(".option", { hasText: "Yes" }).click();
    await card.locator("button.send").click();
    await expect(page.locator("main > .card:not(.done)")).toHaveCount(2);
    const done = page.locator(".settled .card.done");
    await expect(done).toHaveCount(1);
    await expect(done).toContainText("Question colour?");
    await expect(done.getByRole("button", { name: "Geri al" })).toBeVisible();
    const record = home.read("colour");
    home.write("agents/main/decisions/colour.json", { ...record, applied: { result: "done", when: new Date().toISOString() } });
    await expect(done).toHaveCount(0, { timeout: 8000 });
    await expect(page.locator("main > .card:not(.done)")).toHaveCount(2);
    expect(wrong).toEqual([]);
    await context.close();
  });
});
