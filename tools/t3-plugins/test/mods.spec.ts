// Both mods in T3 Code's own page, with the t3-forge test server. Run: tools/t3-plugins/run test
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { type Desk, expect, test as base, world } from "../.forge/tests/support/desk.ts";
import { allowedLooks } from "../.forge/cli/design-walk.ts";
import { bodyRoot, drawnFrame, rootHtml, themeVariables, walkScoped } from "./place.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
// REAL=1: a copy of the real inboxes, to look at. Its pictures are private and go to tmp/.
const REAL = process.env.REAL === "1", LOOK = path.join(HOME, "tmp/t3-plugins/look"), OUT = path.join(LOOK, "window");
const decision = (id: string, more: object = {}) => ({ id, agent: "main", task: "job", question: `Question ${id}?`, why: "Because.", options: [{ id: "yes", label: "Yes", detail: "A detail" }, { id: "no", label: "No" }], recommended: "yes", asked: "2030-01-01", ...more });

/** A small striped picture, so the page has something real to show. */
function png(width: number, height: number, [r, g, b]: number[]): Buffer {
  const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const part = (name: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(name), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4);
    out.writeUInt32BE((body.reduce((crc, byte) => crcs[(crc ^ byte) & 255]! ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  const rows = Array.from({ length: height }, (_, y) => Buffer.from([0, ...Array.from({ length: width }, (_, x) => ((x + y) >> 4) % 2 ? [r!, g!, b!] : [r! >> 1, g! >> 1, b! >> 1]).flat()]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(rows))), part("IEND", Buffer.alloc(0))]);
}

class Home {
  readonly root: string;
  #page: ChildProcess | null = null;
  url = "";
  constructor(root: string) { this.root = root; }
  write(file: string, value: unknown) { const target = path.join(this.root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)); }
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
    if (REAL) for (const agent of fs.readdirSync(path.join(HOME, "agents"))) fs.cpSync(path.join(HOME, "agents", agent), path.join(home.root, "agents", agent), { recursive: true });
    home.team("main", threads.alpha, [threads.alpha1, threads.alpha2, threads.alpha3]);
    home.team("beta-team", threads.beta, [threads.beta1, threads.beta2, "gone"]);
    if (!REAL) {
      home.write("agents/main/decisions/colour.json", decision("colour", { due: "2030-01-05" }));
      home.write("agents/beta-team/decisions/words.json", decision("words", { agent: "beta-team", options: [], recommended: null }));
      home.write("agents/main/decisions/past.json", decision("past", { answer: { option: "yes", words: "", via: "chat", when: "2030-01-01T00:00:00Z" }, applied: { result: "x", when: "2030-01-01T00:00:00Z" } }));
    }
    const htmlAttDir = path.join(world().t3Home, "attachments"); fs.mkdirSync(htmlAttDir, { recursive: true });
    fs.writeFileSync(path.join(htmlAttDir, `${HTML_ATT_ID}.html`), `<!doctype html><html><head><title>Retry diagram</title></head><body><div style="border:1px solid #d4d4d8;padding:8px">Diagram box</div></body></html>`);
    await home.start();
    for (const id of ["decisions", "superagents"]) { desk.data(id, "settings.json", { home: home.root, page: home.url, start: false }); fs.cpSync(path.join(OWN, id), path.join(desk.own, id), { recursive: true }); }
    await use(home);
    if (test.info().status !== test.info().expectedStatus) for (const id of ["decisions", "superagents"]) { const log = path.join(desk.home, `log/${id}.log`); if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8").slice(0, 1500)); }
    await home.stop();
  }, { auto: true }],
});

/** In the tab every decision is a row; a press opens its card there. */
const unfold = async (panel: import("@playwright/test").FrameLocator | import("@playwright/test").Locator, text: string) => {
  const card = panel.locator(".card", { hasText: text }), row = panel.locator(".ask", { hasText: text });
  await expect(card).toBeAttached();
  if (await row.isVisible()) await row.click();
  await expect(card).toBeVisible();
  return card;
};

test.describe("on a copy of the real inboxes", () => {
  test.skip(!REAL, "only with REAL=1");
  for (const scheme of ["light", "dark"] as const) test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    test("looks", async ({ t3, page }) => {
      await t3.entry("decisions").click();
      await expect(drawnFrame(t3, "panel").locator(".ask").first()).toBeVisible();
      await expect(page.locator("li[data-mod-row]")).toHaveCount(7);
      await t3.rowsRest();
      await page.screenshot({ path: path.join(LOOK, `both-${scheme}.png`) });
    });
  });
});

test.describe("decisions", () => {
  test.skip(REAL, "changes the records");
  test("nothing is sent by the first press, the second sends, and it can be taken back", async ({ t3, home }) => {
    const panel = drawnFrame(t3, "panel");
    await expect(t3.entry("decisions")).toContainText("2");
    await t3.entry("decisions").click();
    const card = await unfold(panel, "Question colour?");
    await card.getByRole("button", { name: /^Yes/ }).click();
    await expect(card.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "true");
    expect(home.read("colour").answer).toBeUndefined();
    await card.getByRole("textbox").fill("a note");
    await card.getByRole("button", { name: /^Yes/ }).click();
    await expect(card.getByText("Yes, a note")).toBeVisible();
    expect(home.read("colour").answer).toMatchObject({ option: "yes", words: "a note", via: "screen" });
    await expect(t3.entry("decisions")).toContainText("1");
    await card.getByRole("button", { name: "Undo" }).click();
    await expect(card.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByRole("textbox")).toHaveValue("a note");
    expect(home.read("colour").answer).toBeUndefined();
    await expect(t3.entry("decisions")).toContainText("2");
  });
  test("words alone, a question back, and later", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), words = panel.locator(".card", { hasText: "Question words?" }), colour = panel.locator(".card", { hasText: "Question colour?" });
    await unfold(panel, "Question words?");
    await words.getByRole("textbox").fill("What for?");
    await words.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(words.locator(".line.user")).toHaveText("What for?");
    await expect(words.getByRole("textbox")).toHaveValue("");
    await words.getByRole("textbox").fill("Blue");
    await words.getByRole("textbox").press("Meta+Enter");
    await expect(words.getByText("Blue")).toBeVisible();
    expect(home.read("words", "beta-team").answer).toMatchObject({ option: null, words: "Blue" });
    await colour.getByRole("button", { name: "Postpone" }).click();
    await colour.getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(colour.getByText(/^Postponed to/)).toBeVisible();
    expect(home.read("colour").later).toBeTruthy();
  });
  test("a question that changed meanwhile isn't answered, and what is typed stays", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    await (await unfold(panel, "Question colour?")).getByRole("textbox").fill("half a thought");
    home.write("agents/main/decisions/colour.json", decision("colour", { question: "Red or blue?" }));
    const card = panel.locator(".card", { hasText: "Red or blue?" });
    await expect(card.getByRole("textbox")).toHaveValue("half a thought");
    await expect(card.getByRole("textbox")).toBeFocused();
    home.write("agents/main/decisions/new.json", decision("new", { urgent: true }));
    await expect(panel.locator(".ask").first()).toContainText("Question new?");
    await expect(card.getByRole("textbox")).toHaveValue("half a thought");
    await expect(t3.page.locator('[data-mod-line="decisions"]')).toContainText("Urgent decision: Question new?");
  });
  test("without the decision page it says so, keeps the cards, and saves nothing", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), card = await unfold(panel, "Question colour?");
    await home.stop();
    await card.getByRole("button", { name: /^No/ }).click();
    await card.getByRole("button", { name: /^No/ }).click();
    await expect(card.getByRole("alert")).toContainText("Not saved");
    expect(home.read("colour").answer).toBeUndefined();
  });
});

test.describe("notes under every option", () => {
  test.skip(REAL, "changes the records");
  const REVIEW = { options: [], recommended: null, review: [{ id: "head", question: "Where does the title stand?", recommended: "middle", options: [{ id: "middle", label: "In the middle" }, { id: "left", label: "At the left", detail: "Like now" }] }, { id: "size", question: "How large is the text?", recommended: "same", options: [{ id: "same", label: "As now" }, { id: "large", label: "One step larger" }] }] };
  test("on a card with options: also under one that isn't chosen, kept while folded and closed, sent, and back with undo", async ({ t3, home, page }) => {
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), card = await unfold(panel, "Question colour?"), under = (label: string) => card.locator(".noted", { hasText: label });
    // Closed, there is no more than the word under each.
    await expect(card.getByRole("textbox")).toHaveCount(1);
    await under("No").getByRole("button", { name: "Add a note: No" }).click();
    await page.keyboard.type("too dark");
    await expect(under("No").getByRole("textbox")).toHaveValue("too dark");
    await under("Yes").getByRole("button", { name: "Add a note: Yes" }).click();
    // Left empty it goes away, and folds nothing.
    await page.keyboard.press("Escape");
    await expect(under("Yes").getByRole("textbox")).toHaveCount(0);
    await expect(under("Yes").getByRole("button", { name: "Add a note: Yes" })).toBeFocused();
    await card.getByRole("button", { name: /^Yes/ }).click();
    await unfold(panel, "Question words?");
    await t3.page.getByRole("button", { name: "Close Decisions" }).click();
    await t3.entry("decisions").click();
    await unfold(panel, "Question colour?");
    await expect(under("No").getByRole("textbox")).toHaveValue("too dark");
    await expect(card.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "true");
    await card.getByRole("button", { name: "Send the decision" }).click();
    await expect(card).toContainText("Yes, 1 note");
    expect(home.read("colour").answer).toMatchObject({ option: "yes", words: "", notes: { no: "too dark" } });
    await card.getByRole("button", { name: "Undo" }).click();
    await expect(under("No").getByRole("textbox")).toHaveValue("too dark");
    // A note alone is an answer, too.
    await card.getByRole("button", { name: /^Yes/ }).press("Escape");
    await expect(card.getByRole("button", { name: /^Yes/ })).toHaveAttribute("aria-pressed", "false");
    await card.getByRole("button", { name: "Send the decision" }).click();
    await expect.poll(() => home.read("colour").answer).toMatchObject({ option: null, notes: { no: "too dark" } });
  });
  test("on a review: under a question and under a choice", async ({ t3, home, page }) => {
    home.write("agents/main/decisions/look.json", decision("look", REVIEW));
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), card = await unfold(panel, "Question look?");
    await card.getByRole("button", { name: "Add a note: Where does the title stand? At the left" }).click();
    await page.keyboard.type("with a line");
    await card.getByRole("button", { name: "Add a note: How large is the text?", exact: true }).click();
    await page.keyboard.type("on the phone, too");
    await card.getByRole("button", { name: /^One step larger/ }).click();
    await expect(card.getByRole("button", { name: /^One step larger/ })).toHaveAttribute("aria-pressed", "true");
    await card.getByRole("button", { name: "Send with 1 change and 2 notes" }).click();
    await expect(card).toContainText("1 choice changed, the rest as chosen, 2 notes");
    expect(home.read("look").answer).toMatchObject({ picks: { size: "large" }, notes: { "head.left": "with a line", size: "on the phone, too" } });
  });
  test("the ready answers of a step are named in T3 Code's language, their notes, too", async ({ t3, home }) => {
    home.write("agents/main/decisions/step.json", decision("step", { ...KINDS.step.card }));
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question step?");
    await expect(card.getByRole("button", { name: "Add a note: Done" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Add a note: Won't do it" })).toBeVisible();
  });
  test("a note whose option is gone moves to the words for the whole card", async ({ t3, home, page }) => {
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question colour?");
    await card.getByRole("button", { name: "Add a note: No" }).click();
    await page.keyboard.type("too dark");
    home.write("agents/main/decisions/colour.json", decision("colour", { due: "2030-01-05", options: [{ id: "yes", label: "Yes" }, { id: "maybe", label: "Maybe" }] }));
    await expect(card.getByRole("button", { name: /^Maybe/ })).toBeVisible();
    await expect(card.locator(".words")).toHaveValue("too dark");
  });
  test("above the writing box and in the window, and its digits and Enter answer nothing", async ({ t3, home, page }) => {
    const { threads } = world(), asker = { asker: { runtime: "quiet", address: { environment: world().environmentId, thread: threads.alpha } } };
    home.write("agents/main/decisions/colour.json", decision("colour", asker));
    await t3.rowsRest(); await t3.row("alpha").click(); await expect.poll(() => t3.isOpen("alpha")).toBe(true);
    await page.locator('[data-mod-action="decisions"]').click();
    const here = t3.frame("unfolded", "decisions"), submit = page.getByRole("button", { name: /^Submit( answers?)?$/ });
    await expect(submit).toBeDisabled();
    await here.getByRole("button", { name: "Add a note: No" }).click();
    await page.keyboard.type("1 is too dark");
    await expect(here.getByRole("textbox")).toHaveValue("1 is too dark");
    await expect(here.locator('.answer[aria-pressed="true"]')).toHaveCount(0);
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect.poll(() => home.read("colour").answer).toMatchObject({ option: null, words: "", notes: { no: "1 is too dark" } });
    home.write("agents/main/decisions/again.json", decision("again", { due: "2029-01-01", ...asker }));
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal");
    await expect(inside.locator("main h3")).toHaveText("Question again?");
    await inside.getByRole("button", { name: "Add a note: Yes" }).click();
    await page.keyboard.type("2 of them");
    await expect(inside.locator('main .answer[aria-pressed="true"]')).toHaveCount(0);
    expect(home.read("again").answer).toBeUndefined();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-mod-modal]")).toBeVisible();
    await page.keyboard.press("2");
    await page.keyboard.press("Enter");
    await expect.poll(() => home.read("again").answer).toMatchObject({ option: "no", notes: { yes: "2 of them" } });
  });
  test("decisions of one work stand together in the order they were asked, and say so", async ({ t3, home }) => {
    for (const [id, task, at] of [["zebra", "shop", "2030-01-01T10:00:00Z"], ["apple", "shop", "2030-01-01T10:05:00Z"], ["melon", "garden", "2030-01-01T10:02:00Z"]] as const) home.write(`agents/main/decisions/${id}.json`, decision(id, { task, at, due: "2030-01-02" }));
    await t3.entry("decisions").click();
    const rows = drawnFrame(t3, "panel").locator(".ask:visible");
    await expect(rows).toHaveCount(5);
    for (const [i, [id, place]] of ([["zebra", "1/2"], ["apple", "2/2"], ["melon", ""]] as const).entries()) { await expect(rows.nth(i)).toContainText(`Question ${id}?`); if (place) await expect(rows.nth(i)).toContainText(place); else await expect(rows.nth(i)).not.toContainText("/"); }
  });
  test("an older decision page gets no note it would drop", async ({ t3, desk }) => {
    desk.edit("decisions", "server.js", (code) => code.replace("take({ decisions, answered, broken, notes, asked, left,", "take({ decisions, answered, broken, notes: _, asked, left: _left,").replace("goesAt(left)", "goesAt(undefined)").replace("broken, notes, asked, goes", "broken, asked, goes"));
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question colour?");
    await expect(card.getByRole("button", { name: /note/i })).toHaveCount(0);
  });
  for (const scheme of ["dark", "light"] as const) test.describe(scheme, () => {
    test.use({ colorScheme: scheme, deviceScaleFactor: 2 });
    test(`notes, looks, ${scheme}`, async ({ t3, home, page }) => {
      const { threads } = world(), to = (name: string) => `tmp/t3-plugins-panels/notes/${name}-${scheme}.png`;
      home.write("agents/main/decisions/colour.json", decision("colour", { question: "Which colour do the buttons get?", asker: { runtime: "quiet", address: { environment: world().environmentId, thread: threads.alpha } }, options: [{ id: "a", label: "Blue", detail: "Like the logo" }, { id: "b", label: "Green" }], recommended: "a" }));
      home.write("agents/main/decisions/look.json", decision("look", { ...REVIEW, question: "I chose these for the new page" }));
      await t3.rowsRest(); await t3.row("alpha").click(); await expect.poll(() => t3.isOpen("alpha")).toBe(true);
      await t3.entry("decisions").click();
      const panel = drawnFrame(t3, "panel"), over = (html: Element) => html.scrollWidth - html.clientWidth;
      await unfold(panel, "Which colour");
      await panel.getByRole("button", { name: "Add a note: Green" }).click();
      await page.keyboard.type("only if it is a dark one");
      await page.waitForTimeout(300);
      await page.screenshot({ path: to("options") });
      await unfold(panel, "I chose these");
      await panel.getByRole("button", { name: "Add a note: Where does the title stand? At the left" }).click();
      await page.keyboard.type("with a line below");
      await page.waitForTimeout(300);
      expect(await rootHtml(panel).evaluate(over)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: to("review") });
      await t3.entry("decisions").click();
      await page.locator('[data-mod-action="decisions"]').click();
      await t3.frame("unfolded", "decisions").getByRole("button", { name: /^Add a note: Blue|^Your note: Blue/ }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: to("line") });
    });
  });
});

test.describe("the list in the tab", () => {
  test.skip(REAL, "changes the records");
  const many = (home: Home, count: number, extra: Record<string, unknown> = {}) => { for (let i = 1; i <= count; i++) home.write(`agents/main/decisions/n${String(i).padStart(2, "0")}.json`, decision(`n${String(i).padStart(2, "0")}`, { due: `2031-01-${String(i).padStart(2, "0")}`, ...extra })); };
  const open = (panel: import("@playwright/test").FrameLocator) => panel.locator(".card:not(.done):visible");
  test("20 decisions are 20 rows: what is urgent first, one open at a time, and the pressed one stays under the pointer", async ({ t3, home, page }) => {
    many(home, 20);
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true, question: "A question ".repeat(40) }));
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), rows = panel.locator(".ask:visible"), row = (id: string) => panel.locator(".ask", { hasText: `Question ${id}?` });
    await expect(rows).toHaveCount(23);
    await expect(open(panel)).toHaveCount(0);
    await expect(rows.first()).toContainText("Urgent");
    await expect(rows.nth(1)).toContainText("Question colour?");
    await expect(rows.nth(1)).toContainText("January 5");
    await expect(rows.nth(1)).toContainText("main");
    // Two lines of the question at most, and one of what is about it.
    for (const { height } of await rows.evaluateAll((all) => all.map((one) => ({ height: one.getBoundingClientRect().height })))) expect(height).toBeLessThanOrEqual(82);
    await row("n02").click();
    await expect(open(panel)).toHaveCount(1);
    await expect(open(panel)).toContainText("Question n02?");
    await row("n06").scrollIntoViewIfNeeded();
    const before = (await row("n06").boundingBox())!.y;
    await row("n06").click();
    await expect(open(panel)).toHaveCount(1);
    await expect(open(panel)).toContainText("Question n06?");
    const after = (await open(panel).boundingBox())!, frame = (await rootHtml(panel).boundingBox())!;
    expect(after.y).toBeLessThanOrEqual(before + 8);
    expect(after.y).toBeGreaterThanOrEqual(frame.y - 1);
    expect(after.y + after.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
    // Its question folds it again, and so do Escape and the arrow.
    await open(panel).locator("h3").click();
    await expect(open(panel)).toHaveCount(0);
    await expect(row("n06")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(open(panel)).toContainText("Question n06?");
    await page.keyboard.press("Escape");
    await expect(open(panel)).toHaveCount(0);
    await row("n06").click();
    await open(panel).getByRole("button", { name: "Fold (Esc)" }).click();
    await expect(open(panel)).toHaveCount(0);
  });
  test("an answer opens the next one, a second Enter answers nothing, and undo brings it back", async ({ t3, home, page }) => {
    many(home, 4);
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    const card = await unfold(panel, "Question n02?");
    await card.getByRole("textbox").fill("so");
    await page.keyboard.press("Meta+Enter");
    await expect(open(panel)).toContainText("Question n03?");
    for (const key of ["Enter", "Meta+Enter"]) await page.keyboard.press(key);
    expect(home.read("n02").answer).toMatchObject({ words: "so" });
    await page.waitForTimeout(400);
    expect(home.read("n03").answer).toBeUndefined();
    await expect(panel.locator(".card.done")).toContainText("Question n02?");
    // Put off counts, too.
    await open(panel).getByRole("button", { name: "Postpone" }).click();
    await open(panel).getByRole("button", { name: /^Tomorrow/ }).click();
    await expect(open(panel)).toContainText("Question n04?");
    await panel.locator(".card.done", { hasText: "n02" }).getByRole("button", { name: "Undo" }).click();
    await expect(open(panel)).toContainText("Question n02?");
    await expect(open(panel)).toHaveCount(1);
    await expect(open(panel).getByRole("textbox")).toHaveValue("so");
    expect(home.read("n02").answer).toBeUndefined();
  });
  test("what is begun stays when it is folded and when the tab is closed, and the row says so", async ({ t3, home }) => {
    many(home, 3);
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), row = panel.locator(".ask", { hasText: "Question n01?" });
    await (await unfold(panel, "Question n01?")).getByRole("textbox").fill("half a thought");
    await unfold(panel, "Question n02?");
    await expect(row).toContainText("Not sent yet");
    await t3.page.getByRole("button", { name: "Close Decisions" }).click();
    await expect(panel.locator(".ask")).toHaveCount(0);
    await t3.entry("decisions").click();
    // The open one is open again.
    await expect(open(panel)).toContainText("Question n02?");
    await expect(row).toContainText("Not sent yet");
    await expect((await unfold(panel, "Question n01?")).getByRole("textbox")).toHaveValue("half a thought");
  });
  test("a single one is open at once, and news open nothing", async ({ t3, home }) => {
    for (const [agent, id] of [["beta-team", "words"]] as const) fs.rmSync(path.join(home.root, `agents/${agent}/decisions/${id}.json`));
    await expect(t3.entry("decisions")).toContainText("1");
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    await expect(open(panel)).toContainText("Question colour?");
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true }));
    await expect(panel.locator(".ask:visible")).toContainText("Question fire?");
    await expect(open(panel)).toHaveCount(1);
    await expect(open(panel)).toContainText("Question colour?");
  });
  // The reader's own theme, by the names a page knows.
  const THEMES = { "T3 Code": {}, "GitHub Dimmed": { dark: { "--background": "#22272e", "--card": "#2d333b", "--border": "#373e47", "--input": "#444c56", "--foreground": "#d1d7e0", "--muted-foreground": "#9da7b3" }, light: { "--background": "#ffffff", "--card": "#f3f3f6", "--border": "#e3e3e6", "--input": "#d1d1d4", "--foreground": "#1f2328", "--muted-foreground": "#55595f" } } } as Record<string, Partial<Record<"dark" | "light", Record<string, string>>>>;
  for (const scheme of ["dark", "light"] as const) for (const [name, theme] of Object.entries(THEMES)) test.describe(`${name}, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    test(`where one decision ends is seen, ${name}, ${scheme}`, async ({ t3, home, page }) => {
      many(home, 4);
      await t3.entry("decisions").click();
      const panel = drawnFrame(t3, "panel");
      const card = await unfold(panel, "Question n02?");
      await rootHtml(panel).evaluate((html, values) => { for (const [key, value] of Object.entries(values)) (html as HTMLElement).style.setProperty(key, value); }, theme[scheme] ?? {});
      await page.mouse.move(400, 40);
      await page.waitForTimeout(400);
      // What is really painted: each edge between two decisions against what lies between them.
      const edge = (one: import("@playwright/test").Locator) => one.evaluate((element) => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!, style = getComputedStyle(element);
        const paint = (...colors: string[]) => { canvas.clearRect(0, 0, 1, 1); for (const color of colors) { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); } const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05; };
        const ground = getComputedStyle(document.documentElement).backgroundColor, against = (value: number) => { const between = paint(ground); return Math.max(value, between) / Math.min(value, between); };
        return { edge: against(paint(ground, style.backgroundColor, style.borderTopColor)), surface: against(paint(ground, style.backgroundColor)) };
      });
      const numbers = { row: await edge(panel.locator(".inbox > li", { hasText: "n03" })), card: await edge(panel.locator(".inbox > li", { hasText: "Question n02?" })) };
      console.log(`contrast ${name} ${scheme}`, JSON.stringify(numbers, (_, value) => (typeof value === "number" ? Number(value.toFixed(2)) : value)));
      for (const { edge } of Object.values(numbers)) expect(edge).toBeGreaterThan(1.4);
      await page.screenshot({ path: `tmp/t3-plugins-panels/rows/edges-${name.replaceAll(" ", "-").toLowerCase()}-${scheme}.png` });
    });
  });
  for (const scheme of ["dark", "light"] as const) test.describe(scheme, () => {
    test.use({ colorScheme: scheme });
    test(`looks, ${scheme}`, async ({ t3, home, page }) => {
      const about = ["Which name does the mod get in the shop?", "The invoice of the hoster went up by a third. Move to the smaller machine, stay, or ask them for the old price first?", "Is the printed text right?", "Read the letter to the landlord", "Two of the five pictures are blurred: take them again?", "May the old backups go?", "Which day for the dentist?"];
      about.forEach((question, i) => home.write(`agents/${i % 3 ? "main" : "beta-team"}/decisions/a${i}.json`, decision(`a${i}`, { agent: i % 3 ? "main" : "beta-team", question, urgent: i === 1, due: i % 2 ? `2030-02-0${i}` : undefined, why: "The page goes to the printer on Friday, and after that nothing can be changed." })));
      await t3.entry("decisions").click();
      const panel = drawnFrame(t3, "panel");
      await expect(panel.locator(".ask")).toHaveCount(9);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `tmp/t3-plugins-panels/rows/closed-${scheme}.png` });
      await unfold(panel, "May the old");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `tmp/t3-plugins-panels/rows/open-${scheme}.png` });
    });
  });
});

test.describe("the line above the writing box", () => {
  // Without a browser: only the server part, in a process of its own, with a decision page that says what is needed here.
  test("a settled worker has it when it was woken and asks something, and only then", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "woken-")), write = (file: string, value: unknown) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), JSON.stringify(value)); };
    write("agents/main/threads.json", { active: { id: "t3:boss" }, workers: { busy: {} }, settled: { woken: {}, quiet: {} } });
    write("agents/other/threads.json", { active: { id: "t3:second" }, workers: {}, settled: null });
    write("agents/main/decisions/colour.json", { asker: { runtime: "t3code", address: { thread: "woken" } } });
    const card = { id: "colour", agent: "main", question: "Which colour?", thread: [], options: [] };
    const code = `const http = await import("node:http"), { default: start } = await import(${JSON.stringify(path.join(OWN, "decisions/server.js"))}), fs = await import("node:fs");
      const page = http.createServer((_, answer) => answer.end(${JSON.stringify(JSON.stringify({ decisions: [card], answered: {}, broken: 0 }))})).listen(0, "127.0.0.1", () => {
        fs.writeFileSync(${JSON.stringify(path.join(root, "settings.json"))}, JSON.stringify({ home: ${JSON.stringify(root)}, page: "http://127.0.0.1:" + page.address().port, start: false }));
        start({ dataDir: ${JSON.stringify(root)}, send() {}, watch: (_, run) => run(), status: (value) => { console.log(JSON.stringify(value.threads)); process.exit(0); } });
      });`;
    try {
      const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 10_000 }), threads = JSON.parse(out) as Record<string, { line?: string }>;
      expect(Object.fromEntries(Object.entries(threads).map(([id, { line }]) => [id, line ?? null]))).toEqual({ busy: null, woken: "1 decision waits for you", boss: "1 decision waits for you", second: null });
    } finally { fs.rmSync(root, { recursive: true }); }
  });
  test.skip(REAL, "changes the records");
  const asked = (thread: string) => ({ asker: { runtime: "quiet", address: { environment: world().environmentId, thread } } });
  const goTo = (t3: import("../.forge/tests/support/desk.ts").T3Page) => async (name: "alpha" | "alpha1" | "alpha2" | "beta" | "notes") => { await t3.rowsRest(); await t3.row(name).click(); await expect.poll(() => t3.isOpen(name)).toBe(true); await expect(t3.writingBox()).toBeVisible(); };
  test("stands for a superagent and its workers, for a worker alone, and elsewhere only for what is urgent", async ({ t3, home, page }) => {
    const { threads } = world(), line = page.locator('[data-mod-line="decisions"]'), go = goTo(t3);
    home.write("agents/main/decisions/colour.json", decision("colour", asked(threads.alpha)));
    home.write("agents/main/decisions/size.json", decision("size", asked(threads.alpha1)));
    home.write("agents/main/decisions/later.json", decision("later", { ...asked(threads.alpha1), later: { until: "2099-01-01", when: "2030-01-01T00:00:00Z" } }));
    await expect(line).toHaveCount(0);
    await go("alpha");
    await expect(line).toHaveText("2 decisions wait for you");
    await go("beta");
    await expect(line).toHaveText("1 decision waits for you");
    await go("alpha1");
    await expect(line).toHaveText("1 decision waits for you");
    // Urgent: named first, and no other superagent's thread shows it.
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true, ...asked(threads.alpha2) }));
    await go("notes");
    await expect(line).toHaveText("Urgent decision: Question fire?");
    await go("alpha");
    await expect(line).toHaveText("Urgent decision: Question fire? · 2 more");
    await go("beta");
    await expect(line).toHaveText("1 decision waits for you");
    // A takeover: the thread that leads now has the line, the old one is like any other.
    home.team("beta-team", threads.notes, []);
    await expect(line).toHaveText("Urgent decision: Question fire?");
    await go("notes");
    await expect(line).toHaveText("1 decision waits for you");
  });
  test("unfolds a list there, opens one like a question, and answers it by the keys", async ({ t3, home, page }) => {
    const { threads } = world(), go = goTo(t3), line = page.locator('[data-mod-line="decisions"]'), here = t3.frame("unfolded", "decisions"), rows = here.locator(".rows button");
    home.write("one.png", png(1200, 750, [90, 140, 240])); home.write("two.png", png(1200, 750, [220, 110, 70]));
    home.write("agents/main/decisions/colour.json", decision("colour", { ...asked(threads.alpha), options: [{ id: "a", label: "Blue", image: "one.png" }, { id: "b", label: "Orange", image: "two.png" }], recommended: "a" }));
    home.write("agents/main/decisions/size.json", decision("size", { due: "2030-01-05", ...asked(threads.alpha1) }));
    await go("alpha");
    await t3.writingBox().click();
    await page.keyboard.type("half a message");
    await page.locator('[data-mod-line="decisions"]').click();
    await expect(rows).toHaveText([/Question size\?/, /Question colour\?/]);
    await rows.nth(1).click();
    await expect(here.getByRole("heading", { name: "Question colour?" })).toBeVisible();
    // A picture is shown large and chooses nothing.
    await here.locator(".option img").nth(1).click();
    const large = page.getByRole("dialog", { name: "Expanded image preview" });
    await expect(large).toContainText("Orange (2/2)");
    await expect(large.getByRole("button", { name: "Close image preview" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(large).toContainText("Blue (1/2)");
    await page.keyboard.press("Escape");
    await expect(large).toHaveCount(0);
    await expect(here.locator('.option[aria-pressed="true"]')).toHaveCount(0);
    await expect.poll(() => here.locator("body").evaluate(() => document.hasFocus())).toBe(true);
    await page.keyboard.press("2");
    await page.keyboard.press("Enter");
    await expect(line).toHaveText("1 decision waits for you");
    expect(home.read("colour").answer).toMatchObject({ option: "b" });
    await expect(rows).toHaveCount(1);
    await expect(here.locator("#said")).toContainText("Orange");
    // The other superagent's thread is folded, and this one is as it was.
    await go("beta");
    await expect(page.locator("[data-mod-unfolded]")).toHaveCount(0);
    await go("alpha");
    await expect(rows.or(here.locator(".card"))).toHaveCount(1);
    if (await rows.count() > 0) await rows.first().click();
    await here.getByRole("button", { name: /^Yes/ }).click();
    await here.getByRole("button", { name: /^Yes/ }).click();
    // The last one can still be taken back.
    await expect(here.getByText("Everything here is settled.")).toBeVisible();
    await here.getByRole("button", { name: "Undo" }).click();
    await expect(here.getByRole("heading", { name: "Question size?" })).toBeVisible();
    expect(home.read("size").answer).toBeUndefined();
    await line.click();
    await expect(t3.writingBox()).toHaveText("half a message");
    await expect(page.locator("[data-mod-unfolded]")).toHaveCount(0);
  });
  test("Start begins at the most urgent one, and goes on until nothing waits", async ({ t3, home, page }) => {
    const { threads } = world(), here = t3.frame("unfolded", "decisions"), title = (id: string) => here.getByRole("heading", { name: `Question ${id}?` }), line = page.locator('[data-mod-line="decisions"]'), step = page.locator("[data-mod-step]");
    home.write("agents/main/decisions/later.json", decision("later", { due: "2030-01-05", ...asked(threads.alpha) }));
    home.write("agents/main/decisions/sooner.json", decision("sooner", { due: "2029-01-05", ...asked(threads.alpha1) }));
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true, due: "2031-01-05", ...asked(threads.alpha) }));
    await goTo(t3)("alpha");
    await expect(line).toContainText("Urgent decision: Question fire?");
    // The pointer that comes for the button may unfold the list first.
    await page.locator('[data-mod-action="decisions"]').click();
    await expect(title("fire")).toBeVisible();
    await expect(step).toHaveText("1/4");
    await expect(page.locator("[data-mod-modal]")).toHaveCount(0);
    await page.mouse.move(700, 60, { steps: 4 });
    for (const [id, next, at] of [["fire", "sooner", "2/4"], ["sooner", "colour", "3/4"]] as const) {
      await expect(title(id)).toBeVisible();
      await page.keyboard.press("1");
      await page.keyboard.press("Enter");
      await expect(title(next)).toBeVisible();
      await expect(step).toHaveText(at);
      // Saved, and said so.
      await expect(here.locator("#said")).toContainText(`Question ${id}?`);
      expect(home.read(id).answer).toBeTruthy();
    }
    // Taken back it is there again, and answered once more the round goes on.
    await here.getByRole("button", { name: "Undo" }).click();
    await expect(title("sooner")).toBeVisible();
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    // The home of these checks has one more, due between those two.
    for (const id of ["colour", "later"]) {
      await expect(title(id)).toBeVisible();
      await page.keyboard.press("1");
      await page.keyboard.press("Enter");
      await expect(here.locator("#said")).toContainText(`Question ${id}?`);
    }
    await expect(here.getByText("Everything here is settled.")).toBeVisible();
    await expect(page.locator("[data-mod-unfolded]")).toHaveCount(0, { timeout: 12_000 });
  });
  test("Start with a single one shows that; the list leaves the round", async ({ t3, home, page }) => {
    const { threads } = world(), here = t3.frame("unfolded", "decisions"), start = page.locator('[data-mod-action="decisions"]');
    home.write("agents/main/decisions/colour.json", decision("colour", asked(threads.alpha)));
    await goTo(t3)("alpha");
    await start.click();
    await expect(here.getByRole("heading", { name: "Question colour?" })).toBeVisible();
    const step = page.locator("[data-mod-step]"), previous = page.getByRole("button", { name: /^Previous/ });
    await expect(step).toHaveCount(0);
    home.write("agents/main/decisions/size.json", decision("size", asked(threads.alpha1)));
    await expect(step).toHaveText("1/2");
    await expect(previous).toHaveCount(0);
    await page.keyboard.press("ArrowDown");
    await expect(step).toHaveText("2/2");
    await previous.click();
    await expect(step).toHaveText("1/2");
    await here.locator("main").click({ position: { x: 3, y: 3 } });
    await page.keyboard.press("Escape");
    await expect(here.locator(".rows button")).toHaveCount(2);
  });
  test("the note is written in T3 Code's own box, with the option, as a question, and for a card with nothing to choose", async ({ t3, home, page }) => {
    const { threads } = world(), here = t3.frame("unfolded", "decisions"), start = page.locator('[data-mod-action="decisions"]'), box = t3.writingBox(), title = (id: string) => here.getByRole("heading", { name: `Question ${id}?` });
    home.write("agents/main/decisions/colour.json", decision("colour", { due: "2029-01-01", ...asked(threads.alpha) }));
    home.write("agents/main/decisions/size.json", decision("size", { due: "2030-01-01", ...asked(threads.alpha) }));
    home.write("agents/main/decisions/words.json", decision("words", { due: "2031-01-01", options: [], recommended: null, ...asked(threads.alpha) }));
    await goTo(t3)("alpha");
    await start.click();
    await expect(title("colour")).toBeVisible();
    await expect(here.getByRole("textbox")).toHaveCount(0);
    await here.locator(".option").nth(1).click();
    await page.keyboard.press("n");
    await expect(box).toBeFocused();
    await page.keyboard.type("but softer");
    await page.keyboard.press("Enter");
    await expect(title("size")).toBeVisible();
    expect(home.read("colour").answer).toMatchObject({ option: "no", words: "but softer" });
    // A question to the agent keeps the card.
    await here.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(box).toBeFocused();
    await page.keyboard.type("how large?");
    await page.keyboard.press("Enter");
    await expect(here.getByText("how large?")).toBeVisible();
    expect(home.read("size").answer).toBeUndefined();
    await expect(title("size")).toBeVisible();
    await box.click();
    await page.keyboard.press("Alt+Digit1");
    await expect(here.locator('.option[aria-pressed="true"]')).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(title("words")).toBeVisible();
    await expect(page.getByText("Type your answer", { exact: true })).toBeVisible();
    await page.keyboard.type("Hello");
    await page.keyboard.press("Enter");
    await expect.poll(() => home.read("words").answer).toMatchObject({ words: "Hello" });
  });
  test("the list above the writing box and the one in the window tell their rows apart", async ({ t3, home, page }) => {
    const { threads } = world();
    for (const id of ["colour", "size", "third"]) home.write(`agents/main/decisions/${id}.json`, decision(id, asked(threads.alpha)));
    await goTo(t3)("alpha");
    await page.locator('[data-mod-line="decisions"]').click();
    const here = t3.frame("unfolded", "decisions");
    await expect(here.locator(".rows li")).toHaveCount(3);
    expect(await here.locator(".rows li").nth(1).evaluate((one) => getComputedStyle(one).borderTopWidth)).toBe("1px");
    await page.waitForTimeout(300);
    await page.screenshot({ path: `tmp/t3-plugins-panels/rows/line.png` });
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal");
    expect(await inside.locator("#list li").nth(1).evaluate((one) => getComputedStyle(one).borderTopWidth)).toBe("1px");
    await page.screenshot({ path: `tmp/t3-plugins-panels/rows/window.png` });
  });
  test("a new decision shows itself for a while, takes nothing from the writing box, and is answered there", async ({ t3, home, page, desk }) => {
    const { threads } = world(), here = t3.frame("unfolded", "decisions"), open = page.locator("[data-mod-unfolded]"), left = page.locator("[data-mod-time-left]"), line = page.locator('[data-mod-line="decisions"]'), box = t3.writingBox();
    home.write("agents/main/decisions/colour.json", decision("colour", asked(threads.alpha)));
    await goTo(t3)("alpha");
    await expect(line).toHaveText("1 decision waits for you");
    await page.evaluate(() => { document.hasFocus = () => true; });
    await box.click();
    const typing = page.keyboard.type("a message for the agent, not an answer", { delay: 40 });
    // A revised one isn't new.
    home.write("agents/main/decisions/colour.json", decision("colour", { why: "Because of this.", ...asked(threads.alpha) }));
    await page.waitForTimeout(600);
    await expect(open).toHaveCount(0);
    home.write("agents/main/decisions/worker.json", decision("worker", asked(threads.alpha1)));
    await expect(here.getByRole("heading", { name: "Question worker?" })).toBeVisible();
    await expect(left).toBeVisible();
    // The next one only raises the number.
    home.write("agents/main/decisions/third.json", decision("third", { urgent: true, ...asked(threads.alpha2) }));
    await expect(line).toContainText("2 more");
    await expect(here.getByRole("heading", { name: "Question worker?" })).toBeVisible();
    await typing;
    await expect(box).toHaveText("a message for the agent, not an answer");
    for (const id of ["colour", "worker", "third"]) expect(home.read(id).answer).toBeUndefined();
    // A hand moves the pointer there. Without that, a press right after a letter counts as a key the page took.
    { const at = (await box.boundingBox())!; await page.mouse.move(at.x + 60, at.y + 10); await page.mouse.move(at.x + 80, at.y + 2, { steps: 4 }); }
    await here.getByRole("button", { name: /^Yes/ }).click();
    await expect(left).toHaveCount(0);
    // Now the box is the decision's.
    await expect(box).toHaveText("");
    await page.keyboard.press("Enter");
    await expect.poll(() => home.read("worker").answer?.option).toBe("yes");
    expect(home.read("worker").answer.words).toBe("");
    await line.click();
    await expect(box).toHaveText("a message for the agent, not an answer");
    // In the worker's own thread: its own, and nobody else's.
    await goTo(t3)("alpha1");
    await page.evaluate(() => { document.hasFocus = () => true; });
    await page.waitForTimeout(600);
    home.write("agents/main/decisions/other.json", decision("other", asked(threads.alpha2)));
    await page.waitForTimeout(900);
    await expect(open).toHaveCount(0);
    home.write("agents/main/decisions/mine.json", decision("mine", asked(threads.alpha1)));
    await expect(here.getByRole("heading", { name: "Question mine?" })).toBeVisible();
    await line.click();
    // How long, in the tab's own settings.
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel"), times = panel.locator("#times");
    await panel.getByRole("button", { name: "Settings" }).click();
    await expect(times.getByRole("menuitemradio", { name: "For 15 seconds" })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(200);
    await page.screenshot({ path: "tmp/t3-plugins-panels/show/settings.png" });
    await times.getByRole("menuitemradio", { name: "Never" }).click();
    await expect(times).toBeHidden();
    await expect.poll(() => desk.readData("decisions", "show.json")).toBe(0);
    home.write("agents/main/decisions/quiet.json", decision("quiet", asked(threads.alpha1)));
    await expect(line).toContainText("2 decisions");
    await page.waitForTimeout(700);
    await expect(open).toHaveCount(0);
  });
  for (const scheme of ["dark", "light"] as const) test.describe(scheme, () => {
    test.use({ colorScheme: scheme, deviceScaleFactor: 2 });
    test(`a new one, looks, ${scheme}`, async ({ t3, home, page }) => {
      home.write("agents/main/decisions/colour.json", decision("colour", asked(world().threads.alpha)));
      await goTo(t3)("alpha");
      await page.evaluate(() => { document.hasFocus = () => true; });
      await t3.writingBox().click();
      await page.keyboard.type("Thanks, and please also look at the");
      home.write("agents/main/decisions/new.json", decision("new", { question: "Which colour do the buttons get?", why: "The page goes to the printer on Friday.", ...asked(world().threads.alpha1) }));
      await expect(page.locator("[data-mod-time-left]")).toBeVisible();
      await page.waitForTimeout(3000);
      await page.screenshot({ path: `tmp/t3-plugins-panels/show/new-${scheme}.png` });
    });
  });
  test("resting on the line shows the list, and what is begun there stays", async ({ t3, home, page }) => {
    const { threads } = world(), here = t3.frame("unfolded", "decisions"), line = page.locator('[data-mod-line="decisions"]'), open = page.locator("[data-mod-unfolded]");
    for (const id of ["colour", "size"]) home.write(`agents/main/decisions/${id}.json`, decision(id, asked(threads.alpha)));
    await goTo(t3)("alpha");
    await t3.writingBox().click();
    const { x, y } = (await line.boundingBox())!;
    const rest = async () => { await page.mouse.move(x + 60, 80); await page.mouse.move(x + 60, y + 8, { steps: 6 }); };
    await rest();
    await expect(here.locator(".rows button")).toHaveCount(2);
    await expect(t3.writingBox()).toBeFocused();
    // T3 Code's own gap between rows.
    expect(await here.locator(".rows").evaluate((list) => { const [one, two] = [...list.children].map((row) => row.getBoundingClientRect()); return two!.top - one!.bottom; })).toBe(4);
    await page.mouse.move(x + 60, 80, { steps: 6 });
    await expect(open).toHaveCount(0);
    await rest();
    await here.getByRole("button", { name: /Question size/ }).click();
    await here.locator(".option").first().click();
    await page.mouse.move(x + 60, 80, { steps: 6 });
    await page.waitForTimeout(800);
    await expect(here.locator('.option[aria-pressed="true"]')).toHaveCount(1);
  });
  test("leads to the tab with that part, also when it is open with another", async ({ t3, home, page }) => {
    const { threads } = world(), go = goTo(t3), panel = drawnFrame(t3, "panel"), chosen = panel.locator("#agents [aria-pressed=true]"), here = t3.frame("unfolded", "decisions");
    const right = async () => { await page.locator('[data-mod-line="decisions"]').click(); await expect(here.locator(".card, .rows")).toBeVisible(); const link = here.getByRole("button", { name: "Open in the panel" }); if (await link.count() > 0) await link.click(); else await here.locator("body").evaluate(() => void (window as any).t3.open("panel").then(() => (window as any).t3.close())); await expect(page.locator("[data-mod-unfolded]")).toHaveCount(0); };
    home.write("agents/main/decisions/colour.json", decision("colour", asked(threads.alpha)));
    home.write("agents/main/decisions/size.json", decision("size", asked(threads.alpha1)));
    await go("alpha");
    await right();
    await expect(chosen).toHaveText("main 2");
    await go("beta");
    // The tab stayed in the other thread.
    await expect(page.locator("[data-mod-panel]")).toHaveCount(0);
    await right();
    await expect(chosen).toHaveText("beta-team 1");
    await expect(panel.locator(".card")).toHaveText(/Question words\?/);
    await go("alpha1");
    await right();
    await expect(panel.locator(".card")).toHaveText(/Question size\?/);
    await expect(chosen).toHaveText(/ 1$/);
    await panel.getByRole("button", { name: /^All/ }).click();
    await expect(panel.locator(".card")).toHaveCount(3);
    await go("alpha");
    await right();
    await expect(chosen).toHaveText("main 2");
    // The sidebar's number is about all of them.
    await t3.entry("decisions").click(); await t3.entry("decisions").click();
    await expect(chosen).toHaveText("All 3");
  });
  for (const [size, width, scheme] of [["wide", 1280, "dark"], ["wide", 1280, "light"], ["narrow", 800, "dark"], ["phone", 400, "light"]] as const) test.describe(`${size} ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: Math.max(800, width), height: 860 } });
    test(`looks at home there, ${size}, ${scheme}`, async ({ t3, home, page }) => {
      const { threads } = world(), here = t3.frame("unfolded", "decisions");
      home.write("one.png", png(1200, 750, [90, 140, 240])); home.write("two.png", png(1200, 750, [220, 110, 70]));
      home.write("agents/main/decisions/colour.json", decision("colour", { ...asked(threads.alpha), question: "Which colour do the buttons get?", why: "Both pass the contrast check; the pages wait for this.", options: [{ id: "a", label: "Blue", detail: "like the logo", image: "one.png" }, { id: "b", label: "Orange", detail: "louder", image: "two.png" }], recommended: "a" }));
      home.write("agents/main/decisions/size.json", decision("size", { urgent: true, question: "Ship the small or the large size first?", ...asked(threads.alpha1) }));
      home.write("agents/main/decisions/z.json", decision("z", { due: "2030-01-05", question: "Is the printed text right?", ...asked(threads.alpha1) }));
      await goTo(t3)("alpha");
      await page.setViewportSize({ width, height: 860 });
      await page.locator('[data-mod-line="decisions"]').click();
      await expect(here.locator(".rows button")).toHaveCount(3);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `line-${size}-${scheme}-list.png`) });
      await here.getByRole("button", { name: /Which colour/ }).click();
      await expect(here.locator(".option img").first()).toHaveJSProperty("naturalWidth", 1200);
      expect(await here.locator("html").evaluate((html) => html.scrollWidth - html.clientWidth)).toBeLessThanOrEqual(0);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `line-${size}-${scheme}-one.png`) });
    });
  });
});

test.describe("the window in the middle", () => {
  test.skip(REAL, "changes the records");
  test.beforeEach(({ home }) => {
    home.write("one.png", png(1200, 750, [90, 140, 240])); home.write("two.png", png(1200, 750, [220, 110, 70]));
    home.write("agents/main/decisions/colour.json", decision("colour", { due: "2030-01-05", options: [{ id: "a", label: "Blue", detail: "Calm", image: "one.png" }, { id: "b", label: "Orange", detail: "Loud", image: "two.png" }], recommended: "a" }));
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true }));
  });
  test("works through all of them by the keys, urgent first, and ends calmly", async ({ t3, home, page }) => {
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal"), question = inside.locator("main h3"), count = inside.locator("#count");
    await expect(question).toHaveText("Question fire?");
    await expect(count).toHaveText("Decisions 0 / 3");
    await expect.poll(() => bodyRoot(inside).evaluate(() => document.hasFocus())).toBe(true);
    // The same number twice chooses, it doesn't send.
    await page.keyboard.press("2"); await page.keyboard.press("2"); await page.keyboard.press("1");
    await expect(inside.locator(".answer").first()).toHaveAttribute("aria-pressed", "true");
    expect(home.read("fire").answer).toBeUndefined();
    await page.keyboard.press("n");
    await page.keyboard.type("1 note");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(question).toHaveText("Question colour?");
    expect(home.read("fire").answer).toMatchObject({ option: "yes", words: "1 note" });
    await expect(count).toHaveText("Decisions 1 / 3");
    // Taken back from the line below, it is there again with what was written.
    await inside.locator("#said").getByRole("button", { name: "Undo" }).click();
    await expect(question).toHaveText("Question fire?");
    await expect(inside.getByRole("textbox")).toHaveValue("1 note");
    expect(home.read("fire").answer).toBeUndefined();
    await page.keyboard.press("Enter");
    await expect(question).toHaveText("Question colour?");
    await page.keyboard.press("ArrowDown");
    await expect(question).toHaveText("Question words?");
    // The page has the keys as a whole, so nothing in it is framed as if it were pressed next.
    expect(await inside.locator("main").evaluate((main) => [document.activeElement === main, main.matches(":focus-visible"), getComputedStyle(main).boxShadow, getComputedStyle(main).outlineStyle])).toEqual([true, true, "none", "none"]);
    // Rows stand as far apart as in T3 Code's own lists, so two marked ones don't run together.
    expect(await inside.locator("#list li").evaluateAll((rows) => rows.slice(1).map((row, i) => Math.round(row.getBoundingClientRect().top - rows[i]!.getBoundingClientRect().bottom)))).toEqual([4, 4]);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("e");
    await page.keyboard.press("1");
    await expect(question).toHaveText("Question words?");
    expect(home.read("colour").later).toBeTruthy();
    await page.keyboard.press("n");
    await page.keyboard.type("Blue");
    await page.keyboard.press("Meta+Enter");
    await expect(inside.getByRole("heading", { name: "All done" })).toBeVisible();
    await expect(inside.getByText("3 decisions settled just now.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-mod-modal]")).toHaveCount(0);
  });
  test("the mod's Turkish is complete, for the day T3 Code speaks it", async ({ t3, page, desk }) => {
    desk.edit("decisions", "words.js", (code) => code.replace("export const say = () =>", "export const say = () => true ? tr :"));
    await expect.poll(async () => (await desk.mod("decisions"))?.status?.languages?.tr).toEqual({ line: "Acil karar: Question fire?", action: "Başla" });
    expect((await desk.mod("decisions"))!.status!.threads![world().threads.alpha]!.languages!.tr!.line).toBe("Acil karar: Question fire? · 1 karar daha");
    await page.locator('[data-mod-line="decisions"]').click();
    await expect(t3.frame("unfolded", "decisions").getByText("Sağda aç").or(t3.frame("unfolded", "decisions").getByText("Ertele"))).toBeVisible();
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal");
    await expect.poll(() => bodyRoot(inside).evaluate(() => document.hasFocus())).toBe(true);
    await expect(inside.locator("#looks")).toHaveText("Liste soldaTek kararBüyük resim");
    await expect(inside.locator("#count")).toHaveText("Kararlar 0 / 3");
    expect(await bodyRoot(inside).innerText()).not.toMatch(/Postpone|Recommended|choose|Close|waiting|undefined/);
  });
  test("closed half way, a choice and a note are there again", async ({ t3, page }) => {
    const inside = drawnFrame(t3, "modal");
    await t3.openIn("decisions", "in a window");
    await expect(inside.locator("main h3")).toHaveText("Question fire?");
    await inside.locator(".answer").nth(1).click();
    await inside.getByRole("textbox").fill("half a thought");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await expect(page.locator("[data-mod-modal]")).toHaveCount(0);
    await t3.openIn("decisions", "in a window");
    await expect(inside.getByRole("textbox")).toHaveValue("half a thought");
    await expect(inside.locator(".answer").nth(1)).toHaveAttribute("aria-pressed", "true");
  });
  for (const scheme of ["dark", "light"] as const) for (const [size, width, height] of [["wide", 1600, 1000], ["small", 1000, 700], ["phone", 400, 800]] as const) test.describe(`${size} ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: Math.max(1000, width), height } });
    test(`three looks, ${size}, ${scheme}`, async ({ t3, page }) => {
      await t3.openIn("decisions", "in a window");
      await t3.windowStands();
      const inside = drawnFrame(t3, "modal");
      await expect.poll(() => bodyRoot(inside).evaluate(() => document.hasFocus())).toBe(true);
      await expect(inside.locator("main h3")).toHaveText("Question fire?");
      await page.keyboard.press("ArrowDown");
      await expect(inside.locator("main h3")).toHaveText("Question colour?");
      await page.setViewportSize({ width, height });
      for (const look of ["List", "One decision", "Large picture"]) {
        await inside.locator("#looks").getByRole("button", { name: look, exact: true }).click();
        await expect(inside.locator("#looks").getByRole("button", { name: look, exact: true })).toHaveAttribute("aria-pressed", "true");
        await expect(inside.locator(look === "List" ? ".answer img" : "#big img").first()).toHaveJSProperty("naturalWidth", 1200);
        expect(await rootHtml(inside).evaluate((html) => html.scrollWidth - html.clientWidth)).toBeLessThanOrEqual(0);
        // The number to press stands beside the name or on the picture, never on the name.
        const covered = await inside.locator("main .answer").evaluateAll((options) => options.filter((option) => { const [key, label] = ["kbd", ".label"].map((one) => option.querySelector(one)!.getBoundingClientRect()); return key!.width > 0 && key!.left < label!.right && label!.left < key!.right && key!.top < label!.bottom && label!.top < key!.bottom; }).length);
        expect(covered, "numbers on names").toBe(0);
        // T3 Code's own button to close the window lies over the page: nothing to press or read stands under it.
        const close = (await page.locator("[data-mod-modal]").getByRole("button", { name: "Close" }).boundingBox())!, under: string[] = [];
        for (const one of await inside.locator("button, h2, h3, .top > *").all()) {
          const box = await one.boundingBox();
          if (box && box.width > 0 && box.x < close.x + close.width && close.x < box.x + box.width && box.y < close.y + close.height && close.y < box.y + box.height) under.push((await one.textContent()));
        }
        expect(under, "under the window's close button").toEqual([]);
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(OUT, `focus-${size}-${scheme}-${look.replaceAll(" ", "-").toLowerCase()}.png`) });
      }
    });
  });
});

// Everything that can be pressed or scrolled, under the pointer, with the focus, chosen, and beside its neighbours: only what T3 Code's own parts show.
for (const scheme of ["light", "dark"] as const) test.describe(`every state, ${scheme}`, () => {
  test.skip(REAL, "changes the records");
  test.use({ colorScheme: scheme });
  const looks = async (page: import("@playwright/test").Page, frame: import("./place.ts").AnyFrame) => {
    const variables = (frame as any).drawnRoot ? await themeVariables(frame) : await frame.locator("html").evaluate((html) => Object.fromEntries([...(html as HTMLElement).style].filter((name) => name.startsWith("--")).map((name) => [name, (html as HTMLElement).style.getPropertyValue(name)])));
    return walkScoped(page, frame, await allowedLooks(page.context().browser()!, variables, scheme));
  };
  test(`the window is T3 Code's own in every state, ${scheme}`, async ({ t3, page, home }) => {
    test.setTimeout(60_000);
    home.write("one.png", png(1200, 750, [90, 140, 240]));
    home.write("agents/main/decisions/colour.json", decision("colour", { due: "2030-01-05", options: [{ id: "a", label: "Blue", detail: "Calm", image: "one.png" }, { id: "b", label: "Orange", detail: "Loud", image: "one.png" }], recommended: "a", files: ["paper.md"] }));
    home.write("agents/main/decisions/fire.json", decision("fire", { urgent: true }));
    for (let i = 0; i < 12; i++) home.write(`agents/main/decisions/many-${i}.json`, decision(`many-${i}`, { question: `Question ${i} with so many words that they don't fit into one line of the list, nor into two?` }));
    await t3.openIn("decisions", "in a window");
    await t3.windowStands();
    const inside = drawnFrame(t3, "modal");
    await expect(inside.locator("main h3")).toHaveText("Question fire?");
    await inside.locator(".answer .label").first().click();
    await inside.locator("#list button", { hasText: "Question colour?" }).click();
    // On the picture a press shows it large.
    await inside.locator(".answer .label").nth(1).click();
    for (const look of ["List", "One decision", "Large picture"]) {
      await inside.locator("#looks").getByRole("button", { name: look, exact: true }).click();
      expect(await looks(page, inside), look).toEqual([]);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: path.join(OUT, `states-${scheme}-${look.replaceAll(" ", "-").toLowerCase()}.png`) });
    }
  });
  test(`the tab is T3 Code's own in every state, ${scheme}`, async ({ t3, page, home }) => {
    test.setTimeout(60_000);
    for (const [id, { card }] of Object.entries(KINDS)) home.write(`agents/main/decisions/${id}.json`, decision(id, card));
    home.write("one.png", png(320, 200, [90, 140, 240])); home.write("paper.md", "# A paper");
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    // Folded, and each with a card of another kind open.
    await expect(panel.locator(".ask:visible").first()).toBeVisible();
    expect(await looks(page, panel), "folded").toEqual([]);
    for (const id of ["review", "options", "step"]) {
      const card = await unfold(panel, `Question ${id}?`);
      if (id === "options") { await card.locator(".option").first().click(); await card.getByRole("button", { name: "Postpone" }).click(); }
      expect(await looks(page, panel), id).toEqual([]);
    }
  });
  test(`the settings of the superagents are T3 Code's own in every state, ${scheme}`, async ({ t3, page }) => {
    test.setTimeout(60_000);
    await t3.openMenus();
    await page.getByRole("button", { name: "Customize…" }).click();
    const box = page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
    await expect(box.getByRole("tab", { name: "Superagents" })).toBeVisible();
    expect(await looks(page, box)).toEqual([]);
    await box.getByRole("tab", { name: "Figures" }).click();
    await box.getByRole("button", { name: "Choose a figure for Alpha lead" }).click();
    expect(await looks(page, box)).toEqual([]);
  });
});

/** T3 Code opened this address in its own browser: it stands in the address field there. */
const opens = (card: import("@playwright/test").Locator, address: string) => expect(card.page().locator(`input[value*="${address}"]`).first()).toBeVisible();
/** One invented card of every kind, by what makes it special. The decision page's own words for a step come from its store. */
const HTML_ATT_ID = "decision-00000000-0000-0000-0000-0000000000c1-html";
const picks = (id: string, more: object = {}) => ({ id, question: `Choice ${id}?`, recommended: "yes", options: [{ id: "yes", label: "Do it", detail: "About an hour", ...more }, { id: "no", label: "Leave it" }], });
const KINDS: Record<string, { card: object; shows: (card: import("@playwright/test").Locator, home: Home) => Promise<void> }> = {
  options: { card: {}, shows: async (card) => { await expect(card.locator(".option")).toHaveCount(2); await expect(card.getByText("A detail")).toBeVisible(); } },
  recommended: { card: {}, shows: async (card) => { await expect(card.getByRole("button", { name: /^Yes/ })).toContainText("Recommended"); } },
  open: { card: { options: [], recommended: null }, shows: async (card) => { await expect(card.getByPlaceholder("Write your answer")).toBeVisible(); await expect(card.locator(".option")).toHaveCount(0); } },
  step: { card: { step: true, recommended: null, options: [{ id: "done", label: "Yaptım" }, { id: "not-needed", label: "Gerek yok" }, { id: "wont", label: "Yapmayacağım" }] }, shows: async (card) => {
    await expect(card.getByRole("button", { name: /^Done/ })).toBeVisible();
    await expect(card.getByRole("button", { name: "Postpone" })).toHaveCount(0);
    await card.getByRole("button", { name: /^I'll do it on a day/ }).click();
    await expect(card.getByRole("button", { name: /^Tomorrow/ })).toBeVisible();
    await expect(card.getByLabel("Another day")).toBeVisible();
  } },
  review: { card: { options: [], recommended: null, review: [picks("one", { image: "one.png" }), picks("two")] }, shows: async (card) => {
    await expect(card.locator(".item")).toHaveCount(2);
    await expect(card.locator(".choice img")).toHaveJSProperty("naturalWidth", 320);
    await expect(card.getByRole("button", { name: /^Do it/ }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByRole("button", { name: "All as chosen" })).toBeEnabled();
  } },
  urgent: { card: { urgent: true }, shows: async (card) => { await expect(card.getByText("Urgent", { exact: true })).toBeVisible(); } },
  due: { card: { due: "2030-01-05" }, shows: async (card) => { await expect(card.getByText("January 5")).toBeVisible(); } },
  images: { card: { images: ["one.png"] }, shows: async (card) => { await expect(card.getByAltText("Picture 1 of this decision")).toHaveJSProperty("naturalWidth", 320); } },
  "option-image": { card: { options: [{ id: "a", label: "A", image: "one.png" }, { id: "b", label: "B" }], recommended: "a" }, shows: async (card) => { await expect(card.locator(".option img")).toHaveJSProperty("naturalWidth", 320); } },
  files: { card: { files: ["paper.md"] }, shows: async (card, home) => {
    await card.getByRole("link", { name: "paper.md" }).click();
    await opens(card, "/file/files/0");
    expect(await (await fetch(`${home.url}/file/files/0`)).text()).toContain("A paper");
  } },
  again: { card: { again: { id: "past", changed: "it costs more now" } }, shows: async (card) => { await expect(card.getByText("Asked again, because: it costs more now")).toBeVisible(); } },
  thread: { card: { thread: [{ from: "user", text: "Why?", when: "2030-01-01T00:00:00Z" }, { from: "agent", text: "See https://example.org/a.", when: "2030-01-01T00:00:01Z" }] }, shows: async (card, home) => {
    await expect(card.locator(".line.user")).toHaveText("Why?");
    await card.getByRole("link", { name: "example.org/a" }).click();
    await opens(card, "example.org/a");
  } },
  asker: { card: {}, shows: async (card) => { await expect(card.getByRole("link", { name: "main › job" })).toBeVisible(); } },
  html: { card: { html: [{ attachmentId: HTML_ATT_ID, title: "Retry diagram", height: 120, caption: "Diagram caption" }] }, shows: async (card) => { await expect(card.locator(".html-visual iframe")).toBeVisible(); await expect(card.locator(".html-caption")).toHaveText("Diagram caption"); } },
  why: { card: { why: "Read [the page](https://example.org/b) first." }, shows: async (card, home) => {
    await card.getByRole("link", { name: "the page" }).click();
    await opens(card, "example.org/b");
  } },
};
/** What an inbox holds that no card shows, and why. */
const UNSEEN = { id: "", at: "only for the order", agent: "its name is on every card", task: "", question: "on every card", asked: "", mine: "for the superagent", machine: "for the superagent", later: "comes back on its day", answer: "no longer open", takenBack: "for the courier", heard: "for the courier", applied: "no longer open", withdrawn: "no longer open", dismissed: "closed by the user, no longer open", joins: "the page keeps it off the card; who waits is not shown yet", was: "the page keeps it off the card, for what was begun to write" };

test.describe("every kind of card", () => {
  test.skip(REAL, "changes the records");
  test.beforeEach(({ home }) => {
    home.write("one.png", png(320, 180, [90, 140, 240]));
    home.write("paper.md", "# A paper");
    const attDir = path.join(world().t3Home, "attachments"); fs.mkdirSync(attDir, { recursive: true });
    fs.writeFileSync(path.join(attDir, `${HTML_ATT_ID}.html`), `<!doctype html><html><head><title>Retry diagram</title><style>body{margin:8px;font:14px system-ui,sans-serif;color:#27272a;background:#fcfcfc}</style></head><body><div style="border:1px solid #d4d4d8;padding:8px">Diagram box</div></body></html>`);
    for (const [id, { card }] of Object.entries(KINDS)) home.write(`agents/main/decisions/${id}.json`, decision(id, { ...card, asker: { runtime: "quiet", address: { environment: world().environmentId, thread: world().threads.alpha1 } } }));
  });
  test("the inbox knows no field that this list doesn't", () => {
    const source = fs.readFileSync(path.join(HOME, "tools/decisions/store.ts"), "utf8");
    // A long type has a field per line, a short one stands in one line without anything nested.
    const fieldsOf = (type: string) => { const [, short, long] = new RegExp(`export type ${type} = \\{(?: (.+) \\};|\\n([\\s\\S]*?)\\n\\};)`).exec(source)!; return [...(short?.replace(/\/\*\*.*?\*\//g, "").matchAll(/(\w+)\??:/g) ?? long!.matchAll(/^  (\w+)\??:/gm))].map(([, name]) => name!); };
    expect(fieldsOf("Decision")).toContain("withdrawn");
    expect(fieldsOf("Decision").filter((name) => !(name in KINDS) && !(name in UNSEEN)), "New in the inbox: show it in orchestrators/t3/mods/decisions, add it to kinds.js and to KINDS here").toEqual([]);
    // An option's picture and an item's are in KINDS.
    expect(fieldsOf("Option").toSorted()).toEqual(["detail", "html", "id", "image", "label"]);
    expect(fieldsOf("Item").toSorted()).toEqual(["html", "id", "options", "question", "recommended"]);
    expect(fieldsOf("Line").toSorted()).toEqual(["from", "text", "when"]);
  });
  for (const [id, { shows }] of Object.entries(KINDS)) test(id, async ({ t3, home, page }) => {
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), `Question ${id}?`);
    await expect(card).not.toHaveClass(/strange/);
    await shows(card, home);
    await expect(card.getByRole("alert")).toHaveCount(0);
    expect(home.read(id).answer).toBeUndefined();
  });
  test("a picture in a review is shown large by a press or by Z, and picks nothing", async ({ t3, home, page }) => {
    home.write("agents/main/decisions/review.json", decision("review", { options: [], recommended: null, review: [{ id: "one", question: "Choice one?", recommended: "yes", options: [{ id: "yes", label: "Do it", image: "one.png" }, { id: "no", label: "Leave it", image: "one.png" }] }] }));
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question review?"), other = card.getByRole("button", { name: /^Leave it/ }), large = page.getByRole("dialog", { name: "Expanded image preview" });
    await expect(other.locator("img")).toHaveJSProperty("naturalWidth", 320);
    await other.locator("img").click();
    await expect(large).toContainText("Choice one? Leave it (2/2)");
    await page.keyboard.press("Escape");
    await expect(large).toHaveCount(0);
    await expect(other).toHaveAttribute("aria-pressed", "false");
    await other.focus();
    await other.press("z");
    await expect(large).toContainText("Choice one? Leave it (2/2)");
    await expect(large.getByRole("button", { name: "Close image preview" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(large).toHaveCount(0);
    await expect(other).toHaveAttribute("aria-pressed", "false");
    // The keys are back on the card.
    await expect(other).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(other).toHaveAttribute("aria-pressed", "true");
  });
  test("a card with a broken field takes no other away", async ({ t3, home }) => {
    // The decision page lets the first through, without its reason, and names the second.
    home.write("agents/main/decisions/broken.json", { ...decision("broken"), why: undefined });
    home.write("agents/main/decisions/half.json", { ...decision("half"), thread: [null] });
    await t3.entry("decisions").click();
    const panel = drawnFrame(t3, "panel");
    await expect(panel.locator(".card", { hasText: "Question broken?" })).toHaveClass(/strange/);
    await expect((await unfold(panel, "Question colour?")).getByRole("textbox")).toBeVisible();
    await expect(panel.getByText("1 decision file couldn't be read.", { exact: false })).toBeVisible();
  });
  test("a kind nobody taught the mod isn't shown in half", async ({ t3, desk, home }) => {
    desk.edit("decisions", "kinds.js", (code) => code.replace('"review", ', ""));
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question review?");
    await expect(card).toHaveClass(/strange/);
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await card.getByRole("button", { name: "Open it on the decision page" }).click();
    await opens(card, new URL(home.url).host);
  });
  test("a review sends only what was changed, keeps it while the panel is closed, and can be taken back", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question review?"), second = card.locator(".item").nth(1);
    await second.getByRole("button", { name: /^Leave it/ }).click();
    await expect(second).toContainText("changed");
    await card.getByRole("textbox").fill("soon please");
    await t3.page.getByRole("button", { name: "Close Decisions" }).click();
    await expect(card).toHaveCount(0);
    await t3.entry("decisions").click();
    await expect(card.getByRole("textbox")).toHaveValue("soon please");
    await expect(second.getByRole("button", { name: /^Leave it/ })).toHaveAttribute("aria-pressed", "true");
    await card.getByRole("button", { name: "Send with 1 change" }).click();
    await expect(card).toContainText("1 choice changed, the rest as chosen, soon please");
    expect(home.read("review").answer).toMatchObject({ option: null, words: "soon please", picks: { two: "no" } });
    await card.getByRole("button", { name: "Undo" }).click();
    await expect(second.getByRole("button", { name: /^Leave it/ })).toHaveAttribute("aria-pressed", "true");
    expect(home.read("review").answer).toBeUndefined();
    await second.getByRole("button", { name: /^Do it/ }).click();
    await card.getByRole("textbox").fill("");
    await card.getByRole("button", { name: "All as chosen" }).click();
    await expect(card.locator(".result")).toContainText("All as chosen");
    expect(home.read("review").answer.picks ?? {}).toEqual({});
  });
  test("a step is done on another day", async ({ t3, home }) => {
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question step?");
    await card.getByRole("button", { name: /^I'll do it on a day/ }).click();
    await card.getByLabel("Another day").fill("2031-05-06");
    await card.getByRole("button", { name: "OK", exact: true }).click();
    await expect(card).toContainText("You'll do it on May 6");
    expect(home.read("step").later.until).toBe("2031-05-06");
  });
  test("the worker's name opens its thread in this window", async ({ t3 }) => {
    await t3.entry("decisions").click();
    await (await unfold(drawnFrame(t3, "panel"), "Question asker?")).getByRole("link", { name: "main › job" }).click();
    await expect.poll(() => t3.isOpen("alpha1")).toBe(true);
  });
  test("an address that can't be opened can be copied", async ({ t3, desk }) => {
    desk.edit("decisions", "mod.json", (text) => text.replace(', "open-link"', ""));
    await t3.entry("decisions").click();
    const card = await unfold(drawnFrame(t3, "panel"), "Question why?");
    await card.getByRole("link", { name: "the page" }).click();
    await expect(card.getByLabel("This address couldn't be opened from here:")).toHaveValue("https://example.org/b");
    await card.getByRole("button", { name: "Copy" }).click();
    await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
  });
  for (const scheme of ["light", "dark"] as const) test.describe(scheme, () => {
    test.use({ colorScheme: scheme, viewport: { width: 1280, height: 2600 } });
    test("fits the panel and the page", async ({ t3, page }) => {
      await t3.entry("decisions").click();
      const panel = drawnFrame(t3, "panel"), over = (html: Element) => html.scrollWidth - html.clientWidth;
      await (await unfold(panel, "Question step?")).getByRole("button", { name: /^I'll do it on a day/ }).click();
      await unfold(panel, "Question review?");
      await expect(panel.locator(".choice img")).toHaveJSProperty("naturalWidth", 320);
      expect(await rootHtml(panel).evaluate(over)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: path.join(LOOK, `kinds-panel-${scheme}.png`) });
      await t3.entry("decisions").click({ modifiers: ["ControlOrMeta"] });
      const whole = drawnFrame(t3, "page");
      await unfold(whole, "Question review?");
      await expect(whole.locator(".choice img")).toHaveJSProperty("naturalWidth", 320);
      expect(await rootHtml(whole).evaluate(over)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: path.join(LOOK, `kinds-page-${scheme}.png`) });
    });
  });
});

test.describe("superagents", () => {
  test.skip(REAL, "needs the sample threads alone");
  // They rename and settle threads that all of them see, so one after the other.
  test.describe.configure({ mode: "default" });
  const row = (t3: import("../.forge/tests/support/desk.ts").T3Page, name: "alpha" | "alpha1" | "alpha2" | "alpha3" | "beta" | "beta1" | "notes") => t3.row(name).locator("[data-sidebar-row]");
  const field = (t3: Parameters<typeof row>[0], name: Parameters<typeof row>[1]) => t3.row(name).getByLabel("Thread title");
  const inTeam = ["alpha", "alpha1", "alpha2", "alpha3"];
  test.beforeEach(async ({ t3 }) => { await expect(t3.page.locator("li[data-mod-row]")).toHaveCount(7); });

  test("a broken file of one superagent leaves the others as they are", async ({ t3, home, desk }) => {
    await expect(t3.row("alpha")).toHaveAttribute("data-mod-row", "");
    home.write("agents/beta-team/threads.json", { active: { id: 5 }, workers: null });
    await expect(t3.row("beta")).not.toHaveAttribute("data-mod-row");
    await expect(t3.row("alpha")).toHaveAttribute("data-mod-row", "");
    expect((await desk.mod("superagents"))?.error).toBeUndefined();
    home.team("beta-team", world().threads.beta, [world().threads.beta1]);
    await expect(t3.row("beta")).toHaveAttribute("data-mod-row", "");
  });
  // One after the other: both mark the same threads.
  test.describe("the Done mark", () => { test.describe.configure({ mode: "default" }); for (const scheme of ["light", "dark"] as const) test.describe(`finished and not looked at, ${scheme}`, () => {
    test.use({ colorScheme: scheme });
    test("T3 Code's Done mark stands in the place of the time, once, and nothing moves", async ({ t3, page }) => {
      const names = ["alpha", "alpha3"] as const, sizes = async () => Promise.all(names.map(async (name) => { const { width, height } = (await t3.row(name).boundingBox())!; return [width, height]; }));
      const picture = (name: string) => page.screenshot({ path: path.join(LOOK, `done-${name}-${scheme}.png`), clip: { x: 0, y: 60, width: 256, height: 420 } });
      // In a fresh sample nobody has looked at them yet.
      for (const name of names) { await t3.rowsRest(); await t3.row(name).locator("[data-sidebar-row]").click(); await expect(t3.row(name)).not.toContainText("Done"); }
      await t3.rowsRest();
      const before = await sizes();
      await picture("before");
      for (const name of names) {
        await expect(async () => { await t3.row(name).locator("[data-sidebar-row]").click({ button: "right" }); await expect(page.getByRole("menuitem", { name: "Mark unread" })).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 8000 });
        await page.getByRole("menuitem", { name: "Mark unread" }).click();
        await expect(t3.row(name).getByText("Done", { exact: true })).toHaveCount(1);
        await t3.rowsRest();
      }
      expect(await sizes()).toEqual(before);
      await page.mouse.move(700, 400);
      await t3.rowsRest();
      await picture("after");
      for (const name of names) { await t3.row(name).locator("[data-sidebar-row]").click(); await expect(t3.row(name)).not.toContainText("Done"); await t3.rowsRest(); }
    });
  }); });
  test("workers stand under their superagent, and nothing is written", async ({ t3, home }) => {
    await expect(t3.row("alpha")).toContainText("1 waiting for you");
    const order = await t3.order(), before = fs.readFileSync(path.join(home.root, "agents/main/threads.json"), "utf8");
    expect(order.slice(order.indexOf("alpha"), order.indexOf("alpha") + 4).sort()).toEqual(inTeam);
    await t3.rowsRest();
    await t3.row("alpha").getByRole("button", { name: /hide workers/ }).click();
    await expect(t3.row("alpha1").or(t3.row("alpha2"))).toHaveCount(0);
    await expect(t3.row("alpha")).toContainText("1 waiting for you");
    await t3.choose("Show", "Waiting for me");
    await expect.poll(async () => (await t3.order()).toSorted()).toEqual(["alpha", "beta", "beta2"]);
    await t3.choose("Show", "All");
    // A new worker appears by itself.
    home.team("beta-team", world().threads.beta, [world().threads.beta1, world().threads.beta2, world().threads.notes]);
    await expect(t3.row("notes")).toHaveAttribute("data-mod-row", "");
    expect(fs.readFileSync(path.join(home.root, "agents/main/threads.json"), "utf8")).toBe(before);
  });

  for (const name of ["alpha", "alpha1"] as const) test(`${name === "alpha" ? "a superagent" : "a worker"} is renamed in its row, by double-click and by F2, and nothing jumps`, async ({ t3, page }) => {
    const places = () => Promise.all([t3.row(name), t3.row("alpha2"), t3.row("beta"), t3.row(name).locator('[data-t3="title"]')].map(async (one) => { const box = (await one.boundingBox())!; return { x: box.x, y: box.y }; }));
    await t3.rowsRest();
    const before = await places(), old = await t3.row(name).locator('[data-t3="title"]').innerText();
    await row(t3, name).dblclick();
    await expect(field(t3, name)).toBeFocused();
    expect(await places()).toEqual(before);
    const editBox = (await field(t3, name).boundingBox())!;
    expect({ x: editBox.x, y: editBox.y }).toEqual(before[3]);
    await expect(t3.row(name)).toHaveAttribute("data-mod-row", "");
    if (name === "alpha") await expect(t3.row(name).locator(".figure")).toBeVisible();
    await field(t3, name).press("Escape");
    await expect(field(t3, name)).toHaveCount(0);
    await row(t3, name).focus();
    await page.keyboard.press("F2");
    await field(t3, name).fill("A <b>new</b> name & more");
    await field(t3, name).press("Enter");
    await expect(t3.row(name).locator('[data-t3="title"]')).toHaveText("A <b>new</b> name & more");
    // Every check shares the threads: put it back, by a press outside this time.
    await row(t3, name).focus();
    await page.keyboard.press("F2");
    await field(t3, name).fill(old);
    await t3.writingBox().click();
    await expect(t3.row(name).locator('[data-t3="title"]')).toHaveText(old);
  });

  test("harness, device and time are T3 Code's own, and a saved layout moves them", async ({ t3, desk }) => {
    await expect(t3.row("alpha").getByRole("img", { name: "Replay" })).toBeVisible();
    await expect(t3.row("alpha").locator('[slot="t3-device"] svg')).toBeVisible();
    await expect(t3.row("alpha").locator('[slot="t3-time"]')).toHaveText(/^(now|\d+[a-z]+)$/);
    const high = (await t3.row("alpha").boundingBox())!.height;
    desk.data("superagents", "rows.json", { lead: { top: ["title"], bottom: ["harness:name", "device:name", "nonsense"], density: "roomy" }, worker: { top: ["title", "project"], density: "compact" } });
    await expect(t3.row("alpha").getByText("Replay", { exact: true })).toBeVisible();
    await expect(t3.row("alpha").locator(".state, [slot='t3-time']")).toHaveCount(0);
    expect((await t3.row("alpha").boundingBox())!.height).toBeGreaterThan(high);
    await expect(t3.row("alpha1").getByText("project", { exact: true })).toBeVisible();
    desk.data("superagents", "rows.json", "{ half");
    await expect(t3.row("alpha").locator(".state")).toBeVisible();
  });

  test.describe("settings", () => {
    const saved = (desk: Desk) => { try { return desk.readData("superagents", "rows.json"); } catch { return null; } };
    const open = async (t3: Parameters<typeof row>[0]) => {
      await t3.openMenus();
      await t3.page.getByRole("button", { name: "Customize…" }).click();
      const box = t3.page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
      await expect(box.getByRole("tab", { name: "Superagents" })).toHaveAttribute("aria-selected", "true");
      return { box, lane: (name: string) => box.getByRole("group", { name, exact: true }), item: (name: string) => box.getByRole("button", { name, exact: true }) };
    };
    test("dragging, looks and density change the list at once, for superagents and workers apart", async ({ t3, desk, page }) => {
      const { box, lane, item } = await open(t3), drop = async (name: string, to: string) => {
        const from = (await item(name).boundingBox())!, target = (await lane(to).boundingBox())!;
        await page.mouse.move(from.x + 10, from.y + 10);
        await page.mouse.down();
        await page.mouse.move(target.x + target.width - 12, target.y + target.height / 2, { steps: 6 });
        await page.mouse.up();
      };
      await drop("Project", "Middle");
      await expect(lane("Middle").getByRole("button", { name: "Project" })).toBeVisible();
      await expect(t3.row("alpha").getByText("project", { exact: true })).toBeVisible();
      await expect(t3.row("alpha1").getByText("project", { exact: true })).toHaveCount(0);
      await box.getByLabel("Show Harness as").selectOption("Icon and name");
      await expect(t3.row("alpha").getByText("Replay", { exact: true })).toBeVisible();
      await drop("Time", "Hidden");
      await expect(t3.row("alpha").locator('[slot="t3-time"]')).toHaveCount(0);
      // Every row needs its name.
      await drop("Name", "Hidden");
      await expect(lane("Top").getByRole("button", { name: "Name" })).toBeVisible();
      await box.getByRole("tab", { name: "Workers" }).click();
      const high = (await t3.row("alpha1").boundingBox())!.height;
      await box.getByRole("button", { name: "Compact" }).click();
      await expect.poll(async () => (await t3.row("alpha1").boundingBox())!.height).toBeLessThan(high);
      expect(saved(desk)).toMatchObject({ lead: { top: ["title", "space"], middle: ["project"], density: "normal" }, worker: { density: "compact" } });
      await page.reload();
      await expect(t3.row("alpha").getByText("project", { exact: true })).toBeVisible();
    });
    test("the keyboard does the same, and Reset gives the start back", async ({ t3, desk, page }) => {
      const { box, lane, item } = await open(t3);
      await expect(box.getByRole("button", { name: "Reset" })).toBeDisabled();
      await item("Time").focus();
      await page.keyboard.press("ArrowLeft");
      await expect(item("Time")).toBeFocused();
      await expect.poll(() => saved(desk)?.lead.top).toEqual(["title", "time", "space"]);
      await page.keyboard.press("ArrowDown");
      await expect(lane("Middle").getByRole("button", { name: "Time" })).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(lane("Hidden").getByRole("button", { name: "Time" })).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(lane("Bottom").getByRole("button", { name: "Time" })).toBeFocused();
      await box.getByRole("button", { name: "Reset" }).click();
      await expect(lane("Top").getByRole("button", { name: "Time" })).toBeVisible();
      await expect.poll(() => saved(desk)?.lead.top).toEqual(["title", "space", "time"]);
    });
    test("quick presses stand, however late the server part tells of the earlier ones", async ({ t3, desk, page }) => {
      desk.edit("superagents", "server.js", (code) => code.replace('send("rows", next)', 'setTimeout(() => send("rows", next), 500)'));
      await expect.poll(async () => (await desk.mod("superagents"))?.error).toBeUndefined();
      await expect(t3.row("alpha")).toHaveAttribute("data-mod-row", "");
      const { box, lane, item } = await open(t3), body = box.locator("body");
      await page.waitForTimeout(800); // the first state comes late as well
      await item("Time").focus();
      // Every order the reader sees, one after the other.
      await body.evaluate((all) => {
        const now = () => [...all.querySelectorAll("[data-line] .items")].map((one) => [...one.children].map((chip) => (chip as HTMLElement).dataset.item).join(" ")).join(" | "), seen = ((window as never as { seen: string[] }).seen = [now()]);
        new MutationObserver(() => { if (now() !== seen.at(-1)) seen.push(now()); }).observe(all, { childList: true, subtree: true });
      });
      const seen = () => body.evaluate(() => (window as never as { seen: string[] }).seen.map((one) => one.split(" | ")[0]));
      for (const key of ["ArrowLeft", "ArrowRight", "ArrowLeft"]) { await page.keyboard.press(key); await page.waitForTimeout(150); }
      await page.waitForTimeout(1200);
      expect(await seen()).toEqual(["title space time", "title time space", "title space time", "title time space"]);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(300);
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(300);
      await page.keyboard.press("ArrowDown");
      await expect(lane("Hidden").getByRole("button", { name: "Time" })).toBeFocused();
      await page.waitForTimeout(1200);
      await expect(lane("Hidden").getByRole("button", { name: "Time" })).toBeFocused();
      expect(JSON.stringify(saved(desk).lead)).not.toContain("time");
      // What another window saves still comes in.
      desk.data("superagents", "rows.json", { lead: { top: ["time", "title"] } });
      await expect(lane("Top").getByRole("button", { name: "Time" })).toBeVisible();
    });
    test("a press that wasn't taken is told in the reader's words", async () => {
      const { saveProblem } = await import(path.join(OWN, "superagents/words.js")), { problemText } = await import(path.join(OWN, "decisions/words.js")), lost = Object.assign(new Error("Not sent: the mods' hub gave no answer. Try again"), { name: "NotSentError" });
      const told = (language: string) => { Object.assign(globalThis, { t3: { language } }); return [saveProblem(lost), problemText(lost), saveProblem(new Error("disk full")), problemText(new Error("disk full"))]; };
      expect(told("en")).toEqual(["Not saved: T3 Code can't reach its mods. Try again.", "Not sent: T3 Code can't reach its mods. Try again.", "Not saved: disk full", "disk full"]);
      expect(told("tr")).toEqual(["Kaydedilemedi: T3 Code eklentilerine ulaşamıyor. Yeniden dene.", "Gönderilmedi: T3 Code eklentilerine ulaşamıyor. Yeniden dene.", "Kaydedilemedi: disk full", "disk full"]);
    });
    for (const scheme of ["light", "dark"] as const) test.describe(scheme, () => {
      test.use({ colorScheme: scheme });
      test("looks", async ({ t3, page }) => { const { lane } = await open(t3); await expect(lane("Hidden")).toBeVisible(); await t3.rowsRest(); await page.screenshot({ path: path.join(LOOK, `settings-${scheme}.png`) }); });
    });
  });

  test("T3 Code's menu settles, snoozes and pins a worker, and the list follows", async ({ t3, page }) => {
    const choose = async (name: Parameters<typeof row>[1], item: RegExp) => { await t3.rowsRest(); await row(t3, name).click({ button: "right" }); await page.getByRole("menuitem", { name: item }).first().click(); };
    await choose("alpha3", /^pin/i);
    // A pinned worker stays with its superagent.
    await t3.rowsRest();
    let order = await t3.order();
    expect(order.slice(order.indexOf("alpha"), order.indexOf("alpha") + 4).sort()).toEqual(inTeam);
    await choose("alpha3", /^unpin/i);
    // Asleep it leaves its superagent, and comes back under it.
    await t3.rowsRest();
    await row(t3, "alpha3").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^snooze/i }).hover();
    await page.getByRole("menuitem", { name: /tomorrow/i }).click();
    await expect.poll(async () => { const now = await t3.order(); return now.indexOf("alpha3") === -1 || !(await t3.row("alpha3").getAttribute("data-mod-row") === ""); }).toBe(true);
    if (await t3.row("alpha3").count() === 0) await page.getByRole("button", { name: /^Snoozed/ }).click();
    await t3.row("alpha3").locator("[data-sidebar-row]").click({ button: "right" });
    await page.getByRole("menuitem", { name: /un-?snooze|wake/i }).first().click();
    await expect(t3.row("alpha3")).toHaveAttribute("data-mod-row", "");
    await choose("alpha3", /^settle|^mark.*settled/i);
    await expect(t3.row("alpha3")).toHaveCount(0);
    await expect(t3.row("alpha")).toBeVisible();
    await page.getByRole("button", { name: /^Settled/ }).click();
    await expect(t3.row("alpha3")).toBeVisible();
    // T3 Code draws it down there.
    await expect(t3.row("alpha3")).not.toHaveAttribute("data-mod-row", "");
    await t3.row("alpha3").locator("[data-sidebar-row]").click({ button: "right" });
    await page.getByRole("menuitem", { name: /un-?settle|reopen/i }).first().click();
    await expect(t3.row("alpha3")).toHaveAttribute("data-mod-row", "");
    order = await t3.order();
    expect(order.slice(order.indexOf("alpha"), order.indexOf("alpha") + 4).sort()).toEqual(inTeam);
  });

  test("keys walk the rows as they stand, past folded ones", async ({ t3, page }) => {
    await t3.rowsRest();
    await t3.row("alpha").getByRole("button", { name: /hide workers/ }).click();
    await expect(t3.row("alpha1")).toHaveCount(0);
    const order = await t3.order(), at = order.indexOf("alpha");
    await row(t3, "alpha").focus();
    for (let step = 1; step <= 3; step++) {
      await page.keyboard.press("ArrowDown");
      await expect(t3.row(order[at + step] as "alpha").locator("[data-sidebar-row]")).toBeFocused();
    }
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect.poll(() => t3.isOpen(order[at + 2] as "alpha")).toBe(true);
  });

  test("filter, sorting and T3 Code's search work together", async ({ t3, page }) => {
    await t3.choose("Sort", "Name");
    await expect.poll(async () => (await t3.order()).filter((name) => inTeam.includes(name))).toEqual(["alpha", "alpha1", "alpha2", "alpha3"]);
    await t3.choose("Show", "Superagents");
    await expect.poll(async () => (await t3.order()).toSorted()).toEqual(["alpha", "alpha1", "alpha2", "alpha3", "beta", "beta1", "beta2"]);
    await page.getByPlaceholder("Search").or(page.getByRole("button", { name: /search/i })).first().click();
    await page.keyboard.type("Research");
    await expect(page.getByText("Research", { exact: true }).first()).toBeVisible();
    // T3 Code: the first empties the field, the second leaves it.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(t3.row("alpha")).toBeVisible();
    await t3.openMenus();
    await expect(t3.menu("Sort")).toHaveAccessibleName("Sort: Name");
    await page.keyboard.press("Escape");
  });

  test("in a narrow sidebar nothing sticks out, and a long title gives way", async ({ t3, page, home }) => {
    home.team("main", world().threads.alpha, [world().threads.alpha1, world().threads.alpha2]);
    const edge = page.getByRole("separator").or(page.locator("[data-sidebar=rail]")).first(), box = await edge.boundingBox().catch(() => null);
    if (box) { await page.mouse.move(box.x + box.width / 2, 400); await page.mouse.down(); await page.mouse.move(150, 400, { steps: 6 }); await page.mouse.up(); }
    for (const name of ["alpha", "alpha2", "beta"] as const) {
      const outer = (await t3.row(name).boundingBox())!;
      const over = await t3.row(name).locator("[data-mod-markup]").evaluate((host) => Math.max(...[...host.shadowRoot!.querySelectorAll("*")].map((one) => one.getBoundingClientRect().right)) - host.getBoundingClientRect().right);
      expect(over, `${name}, ${outer.width} wide`).toBeLessThanOrEqual(0.5);
    }
  });
});
