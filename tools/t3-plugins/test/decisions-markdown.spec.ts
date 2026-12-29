// Markdown in decision text: T3 full-access places render it with T3's ChatMarkdown, the phone page safely.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { drawnFrame } from "./place.ts";
import { expect, test as base, world } from "../.forge/tests/support/desk.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
const asked = (thread: string) => ({ asker: { runtime: "quiet", address: { environment: world().environmentId, thread } } });
const MD = {
  id: "md", agent: "main", task: "job", asked: "2030-01-01",
  question: "Pick **bold** <img src=x onerror=\"window.__mdXss=1\">?",
  why: "First line\nSecond line with *em* and [link](https://example.com) [bad](javascript:window.__mdXss=2) <script>window.__mdXss=3</script>",
  options: [
    { id: "a", label: "**Bold** `option`", detail: "A *detail* with [docs](https://example.org)" },
    { id: "b", label: "Plain option", detail: "line1\nline2" },
  ],
  recommended: "a",
  review: [{ id: "corner", question: "**Corners**?", recommended: "round", options: [{ id: "round", label: "*Round*", detail: "like `so`" }, { id: "square", label: "Square" }] }],
  thread: [{ from: "agent", text: "Agent **note**", when: "2030-01-01T00:00:00Z" }, { from: "user", text: "User `question` with [link](https://example.net)", when: "2030-01-01T00:00:01Z" }],
};
const LONG_WHY = [
  "## Context and current state",
  "The **new page** is built and the user has not read this thread. " + "Background detail explains the actors, terms and current state. ".repeat(28),
  "## Why now",
  "The release waits for this choice. " + "The deadline is Friday and the stakes are a delayed launch. ".repeat(8),
  "## Options and trade-offs",
  "- Keep: low risk, reversible, about 10 minutes.\n- Move: more work, more risk, faster later. " + "Recommendation reasoning is honest about the trade-off. ".repeat(10),
  "## Unknowns and assumptions",
  "The load estimate is not verified. " + "Assumption: the content will not change before launch. ".repeat(8),
  "## Sources and links",
  "Docs: https://example.com/a-very-long-path-that-must-wrap-cleanly-" + "x".repeat(100),
].join("\n\n");
const LONG = {
  id: "long", agent: "main", task: "job", asked: "2030-01-02",
  question: "Should we **keep** the current layout or move to the new one?",
  why: LONG_WHY,
  options: [
    { id: "a", label: "Keep the current layout", detail: "What happens: the page stays as it is; no migration, about 10 minutes, reversible by one revert.\n\n- Effort: small\n- Risk: low\n- Who acts: the agent" },
    { id: "b", label: "Move to the new layout", detail: "What happens: the agent rewrites the page, tests it and sends a preview; about half a day, the old page remains in git." },
  ],
  recommended: "a",
};
const PLAIN = {
  id: "plain", agent: "main", task: "job", asked: "2030-01-01",
  question: "Plain question?", why: "First plain line\nSecond plain line",
  options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes",
};

class Home {
  readonly root: string;
  #page: ChildProcess | null = null;
  url = "";
  constructor(root: string) { this.root = root; }
  write(file: string, value: unknown) { const target = path.join(this.root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(value)); }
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
    home.write("agents/main/decisions/md.json", { ...MD, ...asked(threads.alpha) });
    home.write("agents/main/decisions/plain.json", { ...PLAIN, ...asked(threads.alpha) });
    home.write("agents/main/decisions/long.json", { ...LONG, ...asked(threads.alpha) });
    await home.start();
    desk.data("decisions", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use(home);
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

const checkCard = async (card: any) => {
  await expect(card.locator("h3 strong").first()).toHaveText("bold");
  const unsafe = await card.locator("h3 img[onerror], .why img[onerror], h3 script, .why script, img[src='x'], a[href^='javascript']").evaluateAll((all) => all.map((one) => one.outerHTML));
  expect(unsafe).toEqual([]);
  await expect(card.locator("h3").first()).toContainText("<img src=x onerror=\"window.__mdXss=1\">");
  await expect(card.locator(".why").first()).toContainText("<script>window.__mdXss=3</script>");
  await expect(card.locator(".why").first()).toContainText("bad");
  await expect(card.locator(".why").first().locator("em")).toHaveText("em");
  await expect(card.locator(".why").first().locator("br")).toHaveCount(1);
  await expect(card.locator(".why").first().locator('a[href="https://example.com"]')).toHaveText("link");
  const option = card.locator(".option, .answer", { hasText: "Bold option" }).first();
  await expect(option.locator(".label strong")).toHaveText("Bold");
  await expect(option.locator(".label code")).toHaveText("option");
  await expect(option.locator(".detail em")).toHaveText("detail");
  await expect(option.locator('.detail a[href="https://example.org"]')).toHaveText("docs");
  const item = card.locator(".item").first();
  await expect(item.locator(".asked strong")).toHaveText("Corners");
  await expect(item.locator(".choice").first().locator(".label em")).toHaveText("Round");
  await expect(item.locator(".choice").first().locator(".detail code")).toHaveText("so");
  await expect(card.locator(".line.agent strong")).toHaveText("note");
  await expect(card.locator(".line.user code")).toHaveText("question");
  await expect(card.locator('.line.user a[href="https://example.net"]')).toHaveText("link");
  expect(await card.page().evaluate(() => (window as any).__mdXss)).toBeUndefined();
};

test("T3 panel, page and focus window render Markdown safely, keep plain cards and answers", async ({ t3, home, page }) => {
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message));
  await t3.entry("decisions").click();
  const panel = drawnFrame(t3, "panel");
  const card = await unfold(panel, "Pick bold");
  await checkCard(card);
  // The answer still works from the card with Markdown.
  await card.locator(".option", { hasText: "Plain option" }).click();
  await expect(card.locator(".option", { hasText: "Plain option" })).toHaveAttribute("aria-pressed", "true");
  // A plain card still reads as before, with its line break.
  const plain = await unfold(panel, "Plain question?");
  await expect(plain.locator("h3")).toHaveText("Plain question?");
  await expect(plain.locator(".why br")).toHaveCount(1);
  await expect(plain.locator(".why")).toContainText("First plain line");
  await expect(plain.locator(".why")).toContainText("Second plain line");

  await t3.entry("decisions").click({ modifiers: ["ControlOrMeta"] });
  const whole = drawnFrame(t3, "page");
  const pageCard = await unfold(whole, "Pick bold");
  await expect(pageCard.locator("h3 strong").first()).toHaveText("bold");
  await expect(pageCard.locator(".line.agent strong")).toHaveText("note");

  await t3.openIn("decisions", "in a window");
  await t3.windowStands();
  const modal = drawnFrame(t3, "modal");
  await expect(modal.locator("main h3 strong").first()).toHaveText("bold");
  await expect(modal.locator("main .line.user code")).toHaveText("question");
  await expect(modal.locator("#list .asked strong").first()).toHaveText("bold");
  await modal.locator("main .item .choice", { hasText: "Square" }).click();
  await modal.locator("main").getByRole("button", { name: /Send with/ }).click();
  await expect.poll(() => home.read("md").answer?.picks?.corner).toBe("square");
  expect(wrong).toEqual([]);
});

test("standalone phone page renders Markdown safely and keeps answers", async ({ home, browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message));
  await page.goto(home.url);
  const card = page.locator(".card", { hasText: "Pick bold" });
  await expect(card).toBeVisible();
  await expect(card.locator("h3 strong").first()).toHaveText("bold");
  const unsafe = await card.locator("h3 img[onerror], .why img[onerror], h3 script, .why script, img[src='x'], a[href^='javascript']").evaluateAll((all) => all.map((one) => one.outerHTML));
  expect(unsafe).toEqual([]);
  await expect(card.locator("h3").first()).toContainText("<img src=x onerror=\"window.__mdXss=1\">");
  await expect(card.locator(".why").first()).toContainText("<script>window.__mdXss=3</script>");
  await expect(card.locator(".why").first().locator("em")).toHaveText("em");
  await expect(card.locator(".why").first().locator("br")).toHaveCount(1);
  await expect(card.locator(".why").first().locator('a[href="https://example.com"]')).toHaveText("link");
  const option = card.locator(".option", { hasText: "Bold option" }).first();
  await expect(option.locator(".label strong")).toHaveText("Bold");
  await expect(option.locator(".label code")).toHaveText("option");
  await expect(option.locator(".detail em")).toHaveText("detail");
  await expect(option.locator('.detail a[href="https://example.org"]')).toHaveText("docs");
  const item = card.locator(".item").first();
  await expect(item.locator(".asked strong")).toHaveText("Corners");
  await expect(item.locator(".choice").first().locator(".label em")).toHaveText("Round");
  await expect(item.locator(".choice").first().locator(".detail code")).toHaveText("so");
  await expect(card.locator(".line.agent strong")).toHaveText("note");
  await expect(card.locator(".line.user code")).toHaveText("question");
  await expect(card.locator('.line.user a[href="https://example.net"]')).toHaveText("link");
  expect(await page.evaluate(() => (window as any).__mdXss)).toBeUndefined();
  const plain = page.locator(".card", { hasText: "Plain question?" });
  await expect(plain.locator("h3")).toHaveText("Plain question?");
  await expect(plain.locator(".why br")).toHaveCount(1);
  await card.locator(".choice", { hasText: "Square" }).click();
  await card.locator(":scope > .go").click();
  await expect.poll(() => home.read("md").answer?.picks?.corner).toBe("square");
  expect(wrong).toEqual([]);
  await context.close();
});


test("long rich briefs and option details display and scroll in T3 and on the phone", async ({ t3, page, home, browser }) => {
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message));
  await t3.entry("decisions").click();
  const panel = drawnFrame(t3, "panel");
  const card = await unfold(panel, "Should we");
  await expect(card.locator(".why h2").first()).toHaveText("Context and current state");
  await expect(card.locator(".why ul li")).toHaveCount(2);
  await expect(card.locator(".option", { hasText: "Keep the current layout" }).locator(".detail")).toContainText("Effort: small");
  const fits = async (locator: any) => expect(await locator.evaluate((el: HTMLElement) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await fits(card);
  await card.locator(".option", { hasText: "Move to the new layout" }).click();
  await expect(card.locator(".option", { hasText: "Move to the new layout" })).toHaveAttribute("aria-pressed", "true");

  await t3.openIn("decisions", "in a window");
  await t3.windowStands();
  const modal = drawnFrame(t3, "modal");
  await modal.locator("#list .row", { hasText: "Should we" }).click();
  await expect(modal.locator("main .why h2").first()).toHaveText("Context and current state");
  await expect(modal.locator("main .why ul li")).toHaveCount(2);
  const scroller = await modal.locator("main").evaluate((el: HTMLElement) => ({ overflow: getComputedStyle(el).overflowY, scrollable: el.scrollHeight > el.clientHeight }));
  expect(scroller.overflow).toBe("auto");
  expect(scroller.scrollable).toBe(true);
  await modal.locator("main").evaluate((el: HTMLElement) => { el.scrollTop = el.scrollHeight; });
  await expect(modal.locator("main .options").last()).toBeVisible();

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  phone.on("pageerror", (error) => wrong.push(error.message));
  await phone.goto(home.url);
  const phoneCard = phone.locator(".card", { hasText: "Should we" });
  await expect(phoneCard.locator(".why h2").first()).toHaveText("Context and current state");
  await expect(phoneCard.locator(".why ul li")).toHaveCount(2);
  await expect(phoneCard.locator(".option", { hasText: "Move to the new layout" }).locator(".detail")).toContainText("half a day");
  await fits(phoneCard);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await phoneCard.locator(".option", { hasText: "Move to the new layout" }).click();
  await expect(phoneCard.locator(".option", { hasText: "Move to the new layout" })).toHaveAttribute("aria-pressed", "true");
  await context.close();
  expect(wrong).toEqual([]);
});
