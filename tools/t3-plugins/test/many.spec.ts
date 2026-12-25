// Many places of his mods open at once: a press still reaches the hub, and news still arrive. A browser holds six connections to one address.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import type { T3Page } from "../.forge/tests/support/desk.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";
import { deflateSync } from "node:zlib";
import { type Desk, expect, test as base, world } from "../.forge/tests/support/desk.ts";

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

test.use({ surface: "desktop" });
test("with everything open at once, answers arrive and news are seen", async ({ t3, page, home, desk }) => {
  test.setTimeout(50_000);
  const thread = { environment: world().environmentId, thread: world().threads.alpha };
  for (const id of ["one", "two", "three"]) home.write(`agents/main/decisions/${id}.json`, decision(id, { asker: { runtime: "quiet", address: thread } }));
  home.write("agents/main/decisions/name.json", decision("name"));
  desk.data("inbox", "settings.json", { home: home.root, page: home.url, start: false });
  fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "inbox"), { recursive: true });
  await expect(page.locator("li[data-mod-row]")).toHaveCount(7);
  await expect(t3.frame("card", "inbox").getByRole("textbox")).toBeVisible();
  await t3.entry("decisions").click();
  const tab = t3.frame("panel", "decisions"), inside = page.locator("[data-mod-modal] iframe").contentFrame().locator("iframe").contentFrame();
  await expect(tab.locator(".ask").first()).toBeVisible();
  // Two of them are Decisions here: the copy that draws the card in the sample chat, and the mod itself.
  await page.locator('[data-mod-line="decisions"]').first().click({ timeout: 1500 }).catch(() => {});
  await t3.openIn("decisions", "in a window");
  await expect(inside.locator("main h3")).toBeVisible();
  await page.waitForTimeout(800);
  const frames = page.frames().length;
  const asked = await inside.locator("main h3").textContent(), id = /Question (\w+)/.exec(asked!)![1]!;
  await inside.locator(".answer").first().click();
  await inside.getByRole("button", { name: "Send the decision" }).click();
  await expect.poll(() => home.read(id).answer?.option, { timeout: 5000, message: `the answer to ${id}, ${frames} frames` }).toBe("yes");
  home.write("agents/main/decisions/fresh.json", decision("fresh"));
  await expect(tab.locator(".card", { hasText: "fresh" })).toHaveCount(1);
  await expect(inside.locator("#list")).toContainText("fresh");
});
for (const more of [1, 2, 4]) test(`and with ${more} more mods that listen`, async ({ t3, page, home, desk }) => {
  test.setTimeout(50_000);
  await expect(page.locator("li[data-mod-row]")).toHaveCount(7);
  await t3.entry("decisions").click();
  const card = t3.frame("panel", "decisions").locator(".card", { hasText: "colour" });
  await t3.frame("panel", "decisions").locator(".ask", { hasText: "colour" }).click();
  await expect(card).toBeVisible();
  for (let n = 0; n < more; n++) {
    desk.write(`ears${n}`, "server.js", 'export default ({ send }) => { let n = 0; setInterval(() => send("n", n++), 300); return {}; };');
    desk.write(`ears${n}`, "index.html", '<!doctype html><script src="@page.js"></script><b id="n"></b><script>t3.on("n", (n) => { document.querySelector("#n").textContent = n; });</script>');
    desk.write(`ears${n}`, "mod.json", JSON.stringify({ api: 1, title: `Ears ${n}`, icon: "x", version: "0", places: { top: "index.html" }, server: "server.js" }));
  }
  for (let n = 0; n < more; n++) await expect(t3.frame("top", `ears${n}`).locator("#n")).not.toBeEmpty();
  await page.waitForTimeout(700);
  await card.locator(".option").first().click();
  await card.getByRole("button", { name: "Send the decision" }).click();
  await expect.poll(() => home.read("colour").answer?.option, { timeout: 5000 }).toBe("yes");
});
