// The filter bar of the Decisions window: superagent, status, when/priority, free-text search, combined and empty states.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { type Desk, expect, test as base, world } from "../.forge/tests/support/desk.ts";
import { bodyRoot, drawnFrame, rootHtml } from "./place.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
const decision = (id: string, agent: string, more: object = {}) => ({
  id, agent, task: "job", question: `Question ${id}?`, why: "Because.",
  options: [{ id: "yes", label: "Yes", detail: "A detail" }, { id: "no", label: "No" }], recommended: "yes", asked: "2030-01-01", ...more,
});
const asked = (thread: string) => ({ asker: { runtime: "quiet", address: { environment: world().environmentId, thread } } });
const QUESTIONS = {
  fire: "Acil mi, sonra mı?",
  colour: "Which colour for the buttons?",
  words: "What should the page say?",
  garden: "Bahçeye ışık mı gölge mi?",
  name: "Name the new project?",
};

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
    home.team("main", threads.alpha, [threads.alpha1, threads.alpha2, threads.alpha3]);
    home.team("side-projects", threads.beta, [threads.beta1]);
    home.write("agents/main/decisions/fire.json", decision("fire", "main", { urgent: true, question: QUESTIONS.fire, why: "Işık hızıyla karar ver.", options: [{ id: "now", label: "Şimdi" }, { id: "later", label: "Sonra" }], recommended: "now", ...asked(threads.alpha) }));
    home.write("agents/main/decisions/colour.json", decision("colour", "main", { due: "2030-01-05", question: QUESTIONS.colour, ...asked(threads.alpha) }));
    home.write("agents/main/decisions/words.json", decision("words", "main", { question: QUESTIONS.words, options: [], recommended: null, ...asked(threads.alpha) }));
    home.write("agents/side-projects/decisions/garden.json", decision("garden", "side-projects", { due: "2030-02-01", question: QUESTIONS.garden, options: [{ id: "sun", label: "Güneşli" }, { id: "shade", label: "Gölgeli" }], recommended: "sun", ...asked(threads.beta) }));
    home.write("agents/side-projects/decisions/name.json", decision("name", "side-projects", { question: QUESTIONS.name, options: [], recommended: null, ...asked(threads.beta) }));
    await home.start();
    desk.data("decisions", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use(home);
    if (test.info().status !== test.info().expectedStatus) { const log = path.join(desk.home, "log/decisions.log"); if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8").slice(0, 1500)); }
    await home.stop();
  }, { auto: true }],
});

const openWindow = async (t3: any) => {
  await t3.openIn("decisions", "in a window");
  await t3.windowStands();
  const inside = drawnFrame(t3, "modal");
  await expect(inside.locator("main h3")).toBeVisible();
  await expect.poll(() => bodyRoot(inside).evaluate(() => document.hasFocus())).toBe(true);
  return inside;
};

test.describe("decisions window filters", () => {
  test("superagent, urgency, search (Turkish letters), combined filters and every look", async ({ t3, page }) => {
    const wrong: string[] = [];
    page.on("pageerror", (error) => wrong.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && /decisions|focus\./i.test(message.text())) wrong.push(message.text()); });
    const inside = await openWindow(t3), list = inside.locator("#list"), agents = inside.locator("#agents"), status = inside.locator("#status"), when = inside.locator("#when");
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.fire);
    await expect(inside.locator("#filters")).toBeVisible();
    await expect(agents.getByRole("button", { name: "All 5", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(agents.getByRole("button", { name: "main 3", exact: true })).toBeVisible();
    await expect(agents.getByRole("button", { name: "side-projects 2", exact: true })).toBeVisible();
    await expect(inside.locator("#matches")).toHaveText("5 of 5");
    await expect(inside.locator("#status")).toHaveAttribute("aria-label", "Status");
    await expect(status.getByRole("button", { name: "Waiting", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(status.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "false");

    // One superagent, with counts under the other filters.
    await agents.getByRole("button", { name: "main 3", exact: true }).click();
    await expect(agents.getByRole("button", { name: "main 3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(3);
    await expect(inside.locator("#matches")).toHaveText("3 of 5");
    await expect(inside.locator("#count")).toHaveText("Decisions 0 / 3");
    // Urgent / dated / undated within main.
    await when.getByRole("button", { name: "Urgent", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.fire);
    await expect(inside.locator("#matches")).toHaveText("1 of 5");
    await when.getByRole("button", { name: "Dated", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.colour);
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.colour);
    await when.getByRole("button", { name: "Undated", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.words);
    await when.getByRole("button", { name: "All", exact: true }).click();
    // Across every superagent: urgent first, then dated, then undated.
    await agents.getByRole("button", { name: "All 5", exact: true }).click();
    await when.getByRole("button", { name: "Urgent", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.fire);
    await when.getByRole("button", { name: "Dated", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list).toContainText(QUESTIONS.colour);
    await expect(list).toContainText(QUESTIONS.garden);
    await when.getByRole("button", { name: "Undated", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list).toContainText(QUESTIONS.words);
    await expect(list).toContainText(QUESTIONS.name);
    await when.getByRole("button", { name: "All", exact: true }).click();

    // Search is case- and diacritic-tolerant on questions, why and option labels.
    const search = inside.locator("#search");
    await search.fill("isik");
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list).toContainText(QUESTIONS.fire);
    await expect(list).toContainText(QUESTIONS.garden);
    await expect(inside.locator("#matches")).toHaveText("2 of 5");
    await expect(agents.getByRole("button", { name: "main 1", exact: true })).toBeVisible();
    await expect(agents.getByRole("button", { name: "side-projects 1", exact: true })).toBeVisible();
    await search.fill("gunesli");
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.garden);
    await search.fill("bahceye");
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.garden);
    // Combined: superagent + search.
    await search.fill("isik");
    await agents.getByRole("button", { name: "main 1", exact: true }).click();
    await expect(list.locator("li")).toHaveCount(1);
    await expect(list).toContainText(QUESTIONS.fire);
    await expect(inside.locator("#matches")).toHaveText("1 of 5");
    // Clear filters puts everything back.
    await inside.locator("#filters").getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toHaveValue("");
    await expect(list.locator("li")).toHaveCount(5);
    await expect(inside.locator("#matches")).toHaveText("5 of 5");
    await expect(agents.getByRole("button", { name: "All 5", exact: true })).toHaveAttribute("aria-pressed", "true");

    // The bar stays visible and usable in all three looks.
    await agents.getByRole("button", { name: "main 3", exact: true }).click();
    for (const look of ["List", "One decision", "Large picture"]) {
      await inside.locator("#looks").getByRole("button", { name: look, exact: true }).click();
      await expect(inside.locator("#looks").getByRole("button", { name: look, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expect(inside.locator("#filters")).toBeVisible();
      await when.getByRole("button", { name: "Urgent", exact: true }).click();
      await expect(list).toContainText(QUESTIONS.fire);
      await when.getByRole("button", { name: "All", exact: true }).click();
      expect(await rootHtml(inside).evaluate((html) => html.scrollWidth - html.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(wrong).toEqual([]);
  });

  test("status All/Waiting finds settled ones, live news keep the filter, and no matches clears", async ({ t3, home, page }) => {
    const inside = await openWindow(t3), list = inside.locator("#list"), status = inside.locator("#status"), agents = inside.locator("#agents"), when = inside.locator("#when");
    // Answer the urgent one; default Waiting hides it, All keeps it in its place.
    await inside.locator("main .answer").first().click();
    await inside.getByRole("button", { name: "Send the decision" }).click();
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.colour);
    await expect(inside.locator("#count")).toHaveText("Decisions 1 / 5");
    await expect(status.getByRole("button", { name: "Waiting", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(4);
    await expect(list).not.toContainText(QUESTIONS.fire);
    await expect(inside.locator("#matches")).toHaveText("4 of 5");
    await status.getByRole("button", { name: "All", exact: true }).click();
    await expect(status.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(5);
    await expect(list).toContainText(QUESTIONS.fire);
    await expect(inside.locator("#matches")).toHaveText("5 of 5");
    // The settled row still opens, with its undo.
    await list.getByRole("button", { name: new RegExp(QUESTIONS.fire) }).click();
    await expect(inside.locator("main .card.done")).toContainText(QUESTIONS.fire);
    await expect(inside.locator("main .card.done").getByRole("button", { name: "Undo" })).toBeVisible();
    // Live update while narrow: a new matching one appears, another agent's does not.
    await agents.getByRole("button", { name: "side-projects 2", exact: true }).click();
    await inside.locator("#search").fill("bahce");
    await expect(list.locator("li")).toHaveCount(1);
    home.write("agents/side-projects/decisions/new.json", decision("new", "side-projects", { question: "Bahçeye bir ağaç daha?", options: [], recommended: null, ...asked(world().threads.beta) }));
    home.write("agents/main/decisions/other.json", decision("other", "main", { question: "Bahçeye ne kadar su?", options: [], recommended: null, ...asked(world().threads.alpha) }));
    await expect(list.locator("li")).toHaveCount(2);
    await expect(list).toContainText("Bahçeye bir ağaç daha?");
    await expect(list).not.toContainText("Bahçeye ne kadar su?");
    await expect(inside.locator("#search")).toHaveValue("bahce");
    await expect(agents.getByRole("button", { name: "side-projects 2", exact: true })).toHaveAttribute("aria-pressed", "true");
    // No matches: a clear message and a way out.
    await inside.locator("#search").fill("zzz");
    await expect(list.locator("li")).toHaveCount(0);
    await expect(inside.locator("main")).toContainText("No decisions match these filters");
    await expect(inside.locator("#matches")).toHaveText("0 of 7");
    await inside.locator("main").getByRole("button", { name: "Clear filters" }).click();
    await expect(inside.locator("#search")).toHaveValue("");
    await expect(list.locator("li")).toHaveCount(6);
    await expect(agents.getByRole("button", { name: "All 6", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(status.getByRole("button", { name: "Waiting", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(when.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(inside.locator("#matches")).toHaveText("6 of 7");
    await expect(inside.locator("main h3")).toBeVisible();
  });

  test("typing in the search does not trigger answer keys, and the filters stay usable by keyboard", async ({ t3, page, home }) => {
    const inside = await openWindow(t3), search = inside.locator("#search");
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.fire);
    await search.click();
    await page.keyboard.type("1enz2");
    await expect(search).toHaveValue("1enz2");
    // None of 1, e, n, z reached the card.
    expect(home.read("fire").answer).toBeUndefined();
    expect(home.read("fire").later).toBeUndefined();
    await expect(inside.locator("main")).toContainText("No decisions match these filters");
    // Arrows stay in the field; Escape leaves the field without closing the window or losing the text.
    await page.keyboard.press("ArrowDown");
    await expect(inside.locator("main")).toContainText("No decisions match these filters");
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-mod-modal]")).toHaveCount(1);
    await expect(search).toHaveValue("1enz2");
    // The clear button focuses the search again; clearing restores the list and the card was not changed.
    await inside.locator("#clear-search").click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.fire);
    await expect(inside.locator("main .answer").first()).toHaveAttribute("aria-pressed", "false");
    await expect(inside.locator("#list li")).toHaveCount(5);
    // Filters are buttons with pressed state and labelled groups.
    await expect(inside.locator("#agents")).toHaveAttribute("aria-label", "Superagent");
    await expect(inside.locator("#when")).toHaveAttribute("aria-label", "When");
    await expect(search).toHaveAttribute("aria-label", "Search decisions");
    await inside.locator("#when").getByRole("button", { name: "Dated", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(inside.locator("#when").getByRole("button", { name: "Dated", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(inside.locator("#list li")).toHaveCount(2);
  });

  test("opened from a thread, its scope starts the filter and All clears it", async ({ t3, page }) => {
    const { threads } = world();
    await t3.rowsRest();
    await t3.row("alpha").click();
    await expect.poll(() => t3.isOpen("alpha")).toBe(true);
    await expect(t3.writingBox()).toBeVisible();
    await page.locator('[data-mod-line="decisions"]').click();
    const unfolded = t3.frame("unfolded", "decisions");
    await expect(unfolded.locator(".rows button").first()).toBeVisible();
    await unfolded.getByRole("button", { name: "Open in the panel" }).click();
    const panel = drawnFrame(t3, "panel");
    await expect(panel.getByRole("button", { name: "Open in a window" })).toBeVisible();
    await panel.getByRole("button", { name: "Open in a window" }).click();
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal"), agents = inside.locator("#agents"), list = inside.locator("#list");
    await expect.poll(() => bodyRoot(inside).evaluate(() => document.hasFocus())).toBe(true);
    await expect(inside.locator("main h3")).toHaveText(QUESTIONS.fire);
    // main is the lead of alpha: its own three only, All and side-projects offer the rest.
    await expect(agents.getByRole("button", { name: "main 3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(3);
    await expect(inside.locator("#matches")).toHaveText("3 of 5");
    await expect(agents.getByRole("button", { name: "All 5", exact: true })).toBeVisible();
    await agents.getByRole("button", { name: "All 5", exact: true }).click();
    await expect(agents.getByRole("button", { name: "All 5", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(list.locator("li")).toHaveCount(5);
    await expect(inside.locator("#matches")).toHaveText("5 of 5");
    expect(threads.alpha).toBeTruthy();
  });
});
