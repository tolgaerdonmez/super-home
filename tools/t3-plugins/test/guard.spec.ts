// T3 Code closes a mod's page that takes the keys while he writes. These two never may be taken for one, and every letter arrives where he writes it.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import type { T3Page } from "../.forge/tests/support/desk.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";
import { deflateSync } from "node:zlib";
import { type Desk, expect, test as base, world } from "../.forge/tests/support/desk.ts";
import { drawnFrame } from "./place.ts";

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
    await home.start();
    for (const id of ["decisions", "superagents"]) { desk.data(id, "settings.json", { home: home.root, page: home.url, start: false }); fs.cpSync(path.join(OWN, id), path.join(desk.own, id), { recursive: true }); }
    await use(home);
    if (test.info().status !== test.info().expectedStatus) for (const id of ["decisions", "superagents"]) { const log = path.join(desk.home, `log/${id}.log`); if (fs.existsSync(log)) console.log(fs.readFileSync(log, "utf8").slice(0, 1500)); }
    await home.stop();
  }, { auto: true }],
});

const SENTENCE = "every letter of this belongs to the chat";
async function watch(page: Page, slow: boolean) {
  await page.evaluate((slow) => {
    const all = ((window as any).shut = [] as string[]);
    // Only the guard calls this: each time it takes the keys back from a page.
    const focus = window.focus.bind(window); window.focus = () => { all.push(`keys taken back from ${document.activeElement?.closest("[data-mod-panel], [data-mod-modal], [data-mod-unfolded], [data-mod-card], [data-mod-line], [data-mod-settings]")?.outerHTML.slice(0, 80)}`); focus(); };
    new MutationObserver(() => { for (const one of document.querySelectorAll<HTMLElement>("[data-mod-shut]")) if (!all.includes(one.dataset.modShut!)) all.push(one.dataset.modShut!); }).observe(document.body, { childList: true, subtree: true });
    // T3 Code's page stands still for a moment again and again, as on a busy computer.
    if (slow) { const stall = () => { const end = performance.now() + 60 + Math.random() * 180; while (performance.now() < end); setTimeout(stall, 10 + Math.random() * 60); }; stall(); }
  }, slow);
}
const nobodyShut = async (page: Page) => expect(await page.evaluate(() => (window as any).shut)).toEqual([]);
/** He writes in the chat while `meanwhile` happens. What is there afterwards is what he wrote. */
async function writes(t3: T3Page, meanwhile: (() => unknown)[] = []) {
  const { page } = t3, box = t3.writingBox();
  await box.click();
  // The click lands somewhere in what is there already: go on at its end.
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  const before = (await box.textContent()) ?? "", part = Math.ceil(SENTENCE.length / (meanwhile.length + 1));
  for (let n = 0; n * part < SENTENCE.length; n++) { await page.keyboard.type(SENTENCE.slice(n * part, (n + 1) * part), { delay: 45 }); await meanwhile[n]?.(); }
  await page.waitForTimeout(700);
  expect(await box.textContent()).toBe(`${before}${SENTENCE}`);
  await nobodyShut(page);
}
async function restartHub(desk: Desk) {
  const { port } = new URL(desk.hubUrl), config = path.join(desk.home, "config.json");
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, "utf8")), port: Number(port) }));
  const pid = execFileSync("/usr/sbin/lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]).toString().trim();
  process.kill(Number(pid));
  await expect.poll(() => fetch(`${desk.hubUrl}/mods`).then(() => true, () => false)).toBe(false);
  const hub = spawn(process.execPath, [path.join(HOME, "tools/t3-plugins/.forge/cli/main.ts"), "hub"], { env: { ...process.env, T3_FORGE_HOME: desk.home }, stdio: "ignore" });
  await expect.poll(() => fetch(`${desk.hubUrl}/mods`).then(() => true, () => false)).toBe(true);
  return () => hub.kill();
}
let round = 0;
const edit = (desk: Desk, file: string) => () => desk.edit(file.split("/")[0]!, file.split("/")[1]!, (text) => `${text}\n// ${++round}\n`);

test.use({ surface: "desktop" });
/** In the tab every decision is a row; a press opens its card there. */
const unfold = async (panel: import("@playwright/test").FrameLocator | import("@playwright/test").Locator, text: string) => {
  const card = panel.locator(".card", { hasText: text }), row = panel.locator(".ask", { hasText: text });
  await expect(card).toBeAttached();
  if (await row.isVisible()) await row.click();
  await expect(card).toBeVisible();
  return card;
};
test.describe.configure({ mode: "parallel" });
for (const speed of ["at once", "slowly"]) test.describe(`T3 Code answers ${speed}`, () => {
  test.beforeEach(async ({ t3, page }) => { test.setTimeout(120_000); page.setDefaultTimeout(20_000); await expect(page.locator("li[data-mod-row]")).toHaveCount(7); await watch(page, speed === "slowly"); });
  const asked = { asker: { runtime: "quiet", address: { environment: "", thread: "" } } };
  const about = (thread: ThreadName) => { asked.asker.address = { environment: world().environmentId, thread: world().threads[thread] }; return structuredClone(asked); };

  test("the tab: a note, then the chat, while the card changes, the mod and the hub start again", async ({ t3, page, home, desk }) => {
    const panel = drawnFrame(t3, "panel"), note = panel.locator(".card", { hasText: "colour" }).getByRole("textbox");
    await t3.entry("decisions").click();
    await unfold(panel, "colour");
    await note.click();
    await page.keyboard.type("half a note", { delay: 30 });
    const change = () => home.write("agents/main/decisions/colour.json", decision("colour", { due: "2030-01-05", why: `Because ${++round}.` }));
    await writes(t3, [change, () => home.write(`agents/main/decisions/new${++round}.json`, decision(`new${round}`))]);
    await note.click();
    await page.keyboard.type(" more", { delay: 30 });
    await writes(t3, [change, edit(desk, "decisions/view.js"), change]);
    await expect(note).toHaveValue(/half a note/);
    // An answer, and at once back to the chat.
    await panel.locator(".card", { hasText: "colour" }).locator(".option").first().click();
    await panel.locator(".card", { hasText: "colour" }).getByRole("button", { name: "Send the decision" }).click();
    await writes(t3);
    const stop = await restartHub(desk);
    try { await expect(panel.locator(".card:visible, .ask:visible").first()).toBeVisible({ timeout: 20_000 }); await writes(t3, [change, edit(desk, "decisions/view.js")]); } finally { stop(); }
  });

  test("the window: opened from the chat, all three looks, answers by the keys", async ({ t3, page, home, desk }) => {
    for (const id of ["one", "two", "three"]) home.write(`agents/main/decisions/${id}.json`, decision(id));
    const inside = drawnFrame(t3, "modal"), open = async () => { await t3.openIn("decisions", "in a window"); await expect(inside.locator("main h3")).toBeVisible(); await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-decisions-place="modal"]')))).toBe(true); /* Focus starts inside the drawn modal. */ await page.waitForTimeout(600); };
    for (const look of ["List", "One decision", "Large picture"]) {
      await writes(t3);
      await open();
      await inside.locator("#looks").getByRole("button", { name: look, exact: true }).click();
      // A note from before is there again, with the keys in it.
      await inside.getByRole("textbox").click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("by keys", { delay: 30 });
      await expect(inside.getByRole("textbox")).toHaveValue("by keys");
      edit(desk, "decisions/focus.js")();
      await page.waitForTimeout(900);
      await expect(inside.locator("main h3")).toBeVisible();
      await expect(async () => { await page.keyboard.press("Escape"); await expect(page.locator("[data-mod-modal]")).toHaveCount(0, { timeout: 700 }); }).toPass();
      await nobodyShut(page);
    }
    await open();
    await inside.locator(".answer").first().click();
    await inside.getByRole("button", { name: "Send the decision" }).click();
    await expect(inside.locator("#count")).toContainText("1 /");
    await expect(async () => { await page.keyboard.press("Escape"); await expect(page.locator("[data-mod-modal]")).toHaveCount(0, { timeout: 700 }); }).toPass();
    await writes(t3);
  });

  test("the line above the writing box: unfolded, answered, and left open while he writes", async ({ t3, page, home, desk }) => {
    for (const id of ["one", "two", "three"]) home.write(`agents/main/decisions/${id}.json`, decision(id, about("alpha")));
    await t3.rowsRest();
    await t3.row("alpha").locator("[data-sidebar-row]").click();
    const here = t3.frame("unfolded", "decisions");
    await writes(t3);
    await page.locator('[data-mod-line="decisions"]').click();
    await here.getByRole("button", { name: /Question one/ }).click();
    await page.keyboard.press("n");
    await expect(t3.writingBox()).toBeFocused();
    await page.keyboard.type("said", { delay: 30 });
    await expect(t3.writingBox()).toHaveText("said");
    const change = () => home.write("agents/main/decisions/one.json", decision("one", { ...about("alpha"), why: `Because ${++round}.` }));
    await writes(t3, [change, edit(desk, "decisions/line.js"), change]);
    await expect(page.locator("[data-mod-unfolded=decisions] iframe")).toBeVisible();
    await here.locator("main, body").first().click({ position: { x: 5, y: 5 } });
    await writes(t3, [edit(desk, "decisions/view.js")]);
    await expect(page.getByRole("button", { name: /^Submit( answers?)?$/ })).toBeVisible();
    // The line closed, the chat has what he wrote there before, and nothing else.
    await page.locator('[data-mod-line="decisions"]').click();
    await expect(t3.writingBox()).toHaveText(SENTENCE);
  });

  test("a card in the chat: its field, an answer, and then the chat", async ({ t3, page, home, desk }) => {
    // The sample chat has a card of "inbox" with the id "name": here Decisions answers to that.
    home.write("agents/main/decisions/name.json", decision("name"));
    desk.data("inbox", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "inbox"), { recursive: true });
    const card = drawnFrame(t3, "card", "inbox"), note = card.getByRole("textbox");
    await note.click();
    await page.keyboard.type("in the card", { delay: 30 });
    const change = () => home.write("agents/main/decisions/name.json", decision("name", { why: `Because ${++round}.` }));
    await writes(t3, [change, edit(desk, "inbox/card.html"), change]);
    await expect(note).toHaveValue("in the card");
    await card.locator(".option").first().click();
    await card.getByRole("button", { name: "Send the decision" }).click();
    await writes(t3, [edit(desk, "inbox/view.js")]);
  });

  test("superagents: settings by keys, renaming, search, and the chat", async ({ t3, page, desk }) => {
    const settings = page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
    await writes(t3);
    await t3.openMenus();
    await page.getByRole("button", { name: "Customize…" }).click();
    for (const tab of ["Workers", "Figures", "Superagents"]) await settings.getByRole("tab", { name: tab }).click();
    await settings.getByRole("button", { name: "Time", exact: true }).focus();
    for (const key of ["ArrowLeft", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
    await settings.getByRole("button", { name: "Compact" }).click();
    await writes(t3, [edit(desk, "superagents/settings.js"), edit(desk, "superagents/threads.js")]);
    if (await page.locator("[data-mod-settings]").count()) { await page.locator("[data-mod-settings]").getByRole("button", { name: /close/i }).first().click(); }
    await t3.rowsRest();
    await t3.row("alpha3").locator("[data-sidebar-row]").focus(); await page.keyboard.press("F2");
    const title = t3.row("alpha3").getByLabel("Thread title");
    await expect(title).toBeFocused();
    await page.keyboard.type("another", { delay: 40 }); edit(desk, "superagents/threads.js")();
    await expect(title).toHaveValue("another");
    await title.press("Escape");
    await writes(t3);
  });

  test("control: a page that takes the keys is noticed here", async ({ t3, page, desk, home }) => {
    // The line above the writing box is still a sandboxed page, so T3 Code's key guard watches it.
    home.write("agents/main/decisions/line-guard.json", decision("line-guard", { urgent: true, asker: { runtime: "quiet", address: { environment: world().environmentId, thread: world().threads.alpha } } }));
    await t3.rowsRest();
    await t3.row("alpha").locator("[data-sidebar-row]").click();
    await expect(page.locator('[data-mod-line="decisions"]')).toBeVisible({ timeout: 20_000 });
    await writes(t3);
    await page.locator('[data-mod-line="decisions"]').click();
    await expect(t3.frame("unfolded", "decisions").locator("button").first()).toBeVisible();
    desk.edit("decisions", "line.js", (text) => `${text}
setTimeout(() => { const own = document.body.appendChild(document.createElement("input")); setInterval(() => own.focus(), 300); }, 4000);
`);
    await t3.writingBox().click();
    await expect.poll(() => page.evaluate(() => (window as any).shut.length), { timeout: 20_000 }).toBeGreaterThan(0);
  });
});
