// The superagents' page: they walk about, stay apart and on the screen, and one press leads on.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { FrameLocator, Page } from "@playwright/test";
import { expect, world } from "../.forge/tests/support/desk.ts";
import { type Agent, FOUR, HOME, OWN, phone as onPhone, SIDEWAYS, test, UPRIGHT } from "./yard.ts";

const OUT = path.join(HOME, "tmp/t3-plugins/look/yard"), isWebkit = process.env.CHECK_PHONE === "webkit";
test.use(onPhone);
/** Playwright's own waits for a page to load, and none does. */
const back = async (page: Page) => { await page.evaluate(() => history.back()); await page.waitForTimeout(300); };
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `${name}${isWebkit ? "-webkit" : ""}.png`) });
interface Box { of: string; x: number; y: number; right: number; bottom: number }
/** Where everybody stands, as often as asked, measured in the page itself. */
const watch = (yard: FrameLocator, times: number, pause = 100) => yard.locator("#yard").evaluate(async (box, [times, pause]) => {
  const out: Box[][] = [];
  for (let i = 0; i < times!; i++) { out.push([...box.querySelectorAll<HTMLElement>(".one")].map((one) => { const { x, y, right, bottom } = one.getBoundingClientRect(); return { of: one.dataset.of!, x, y, right, bottom }; })); await new Promise((done) => setTimeout(done, pause)); }
  return { looks: out, width: innerWidth, height: innerHeight };
}, [times, pause]);
function wrong({ looks, width, height }: Awaited<ReturnType<typeof watch>>) {
  const out = new Set<string>();
  for (const boxes of looks) for (const [i, a] of boxes.entries()) {
    if (a.x < -.5 || a.y < -.5 || a.right > width + .5 || a.bottom > height + .5) out.add(`${a.of} leaves the screen`);
    for (const b of boxes.slice(i + 1)) if (a.x < b.right - .5 && b.x < a.right - .5 && a.y < b.bottom - .5 && b.y < a.bottom - .5) out.add(`${a.of} covers ${b.of}`);
  }
  return [...out];
}
const moved = ({ looks }: Awaited<ReturnType<typeof watch>>) => looks[0]!.filter((one, i) => looks.some((boxes) => Math.hypot(boxes[i]!.x - one.x, boxes[i]!.y - one.y) > 20)).map((one) => one.of);
const long = "Everything around the flat in Munich and the move there";
const EIGHT: Record<string, Agent> = Object.fromEntries((["alpha", "beta", "login", "libraries", "notes", "replies", "alpha1", "beta1"] as const).map((thread, n) => [`agent-${n}`, { thread, title: n % 3 === 1 ? long : `Agent number ${n}`, status: (["working", "idle", "working", "failed", "idle", "working", "waiting-for-you", "idle"] as const)[n]!, decisions: n === 0 ? ["One?", "Two?"] : [] }]));

test.describe("without a browser", () => {
  test("on every window nobody covers anybody, and who waits comes to the front", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ground-"));
    fs.copyFileSync(path.join(OWN, "superagents/ground.js"), path.join(folder, "ground.mjs"));
    const { measure, spot, tidy, Yard } = await import(pathToFileURL(path.join(folder, "ground.mjs")).href), late: string[] = [], bad = new Set<string>();
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [width, height] of [[390, 612], [390, 745], [320, 450], [430, 800], [844, 300], [750, 290], [667, 200], [1100, 800]]) for (let n = 1; n <= 10; n++) {
      const ground = measure(width, height, n), name = `${n} on ${width}x${height}`;
      if (ground.size < 56) bad.add(`${name}: small`);
      const overlap = (a: any, b: any) => a.x < b.x + ground.width && b.x < a.x + ground.width && a.y < b.y + ground.height && b.y < a.y + ground.height;
      const rows = tidy(ground, n) as { x: number; y: number }[];
      for (const [i, a] of rows.entries()) { if (!(a.x >= 0 && a.x + ground.width <= width! && a.y >= 0 && a.y + ground.height <= Math.max(height!, ground.total))) bad.add(`${name}: tidy, outside`); for (const b of rows.slice(i + 1)) if (overlap(a, b)) bad.add(`${name}: tidy, covered`); }
      if (ground.isFull || ground.columns * ground.rows === n) continue;
      const yard = new Yard(ground, random), people = Array.from({ length: n }, (_, i) => ({ id: `${i}`, waits: false }));
      yard.settle(people);
      // Everybody walks, some steps at the same time; then the first two begin to wait.
      const under = new Set<string>();
      for (let turn = 0; turn < 400; turn++) {
        if (turn === 200) for (const id of ["0", "1"]) if (yard.all.get(id)) yard.all.get(id).waits = true;
        for (const id of [...under]) if (random() < .5) { yard.arrived(id); under.delete(id); }
        const id = `${Math.floor(random() * n)}`, { step, ask, askStep } = yard.plan(id);
        if (step) { yard.go(id, step); under.add(id); } else if (ask) { yard.go(ask, askStep); under.add(ask); }
        const held = [...yard.all.values()].flatMap((one: any) => one.held);
        if (new Set(held).size !== held.length) bad.add(`${name}: two in one field`);
        for (const one of yard.all.values() as any) { const at = spot(ground, one.cell, random); if (!(at.x >= 0 && at.y >= 0 && at.x + ground.width <= width! && at.y + ground.height <= height!)) bad.add(`${name}: outside`); }
      }
      if (![...yard.all.values()].every((one: any) => !one.waits || yard.isFront(one.cell))) late.push(name);
    }
    expect([...bad]).toEqual([]);
    // With every field taken nobody can walk.
    expect(late).toEqual([]);
    fs.rmSync(folder, { recursive: true });
  });
  test("a decision file with anything in it ends nothing: its question stands, what is no text is left out", async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "asked-")), folder = path.join(data, "agents/main/decisions"), code = path.join(data, "code"), sent: Record<string, { id: string }[]>[] = [];
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(data, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:boss" }, workers: {} }));
    fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ home: data }));
    const files: Record<string, unknown> = { "a-late": { question: "Late?", due: "2030-02-01", asked: "2030-01-01" }, "b-soon": { question: "Soon?", due: "2030-01-02", asked: "2030-01-01" }, number: { question: "Number?", due: 5, asked: 7 }, object: { question: "Object?", due: { a: 1 }, asked: ["x"], later: { until: 9 } }, wrong: { question: 3 }, list: [1], nothing: null, text: "x" };
    for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify(value));
    fs.writeFileSync(path.join(folder, "broken.json"), "{ half");
    fs.cpSync(path.join(OWN, "superagents"), code, { recursive: true });
    fs.writeFileSync(path.join(code, "package.json"), '{"type":"module"}');
    try {
      const { default: start } = await import(pathToFileURL(path.join(code, "server.js")).href) as { default: (host: object) => unknown };
      start({ dataDir: data, watch: (_: string, run: () => void) => run(), send: (topic: string, value: never) => { if (topic === "asked") sent.push(value); }, status() {}, threads() {} });
      expect(sent.at(-1)!.main!.map((one) => one.id).sort()).toEqual(["a-late", "b-soon", "number", "object"]);
      expect(sent.at(-1)!.main!.map((one) => one.id).filter((id) => /^[ab]-/.test(id))).toEqual(["b-soon", "a-late"]);
    } finally { fs.rmSync(data, { recursive: true, force: true }); }
  });
  test("a settled worker that somebody woke stands under its superagent again; the others stay away", async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "settled-")), code = path.join(data, "code"), sent: Record<string, any> = {};
    fs.mkdirSync(path.join(data, "agents/main"), { recursive: true });
    fs.mkdirSync(path.join(data, "agents/other"), { recursive: true });
    fs.writeFileSync(path.join(data, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:boss" }, workers: { busy: {} }, settled: { woken: {}, away: {}, unknown: {} } }));
    fs.writeFileSync(path.join(data, "agents/other/threads.json"), JSON.stringify({ active: { id: "t3:second" }, workers: {}, settled: null }));
    fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ home: data }));
    fs.cpSync(path.join(OWN, "superagents"), code, { recursive: true });
    fs.writeFileSync(path.join(code, "package.json"), '{"type":"module"}');
    const thread = (id: string, section = "active") => ({ id: `e:${id}`, environmentId: "e", threadId: id, title: id, status: "idle", section });
    try {
      const { default: start } = await import(pathToFileURL(path.join(code, "server.js")).href) as { default: (host: object) => unknown };
      start({ dataDir: data, watch: (_: string, run: () => void) => run(), send: (topic: string, value: unknown) => { sent[topic] = value; }, status() {}, threads: (hear: (list: object[]) => void) => setTimeout(() => hear([thread("boss"), thread("second"), thread("busy"), thread("woken"), thread("away", "settled")])) });
      await expect.poll(() => sent.crew?.map((one: any) => [one.name, one.workers.map((worker: any) => worker.threadId).sort()])).toEqual([["main", ["busy", "woken"]], ["other", []]]);
      // The thread list gets its teams from the same place.
      expect(sent.teams.find((one: any) => one.name === "main").workers).toContain("woken");
    } finally { fs.rmSync(data, { recursive: true, force: true }); }
  });
});

for (const scheme of ["dark", "light"] as const) test.describe(scheme, () => {
  test.use({ colorScheme: scheme });
  test("looks", async ({ phone, page }) => {
    await phone.open();
    const yard = phone.t3.frame("page", "superagents");
    await expect(yard.locator(".one")).toHaveCount(4);
    await page.waitForTimeout(2500);
    await shot(page, `yard-${scheme}`);
    await page.setViewportSize(SIDEWAYS);
    await page.waitForTimeout(1500);
    await shot(page, `yard-side-${scheme}`);
    await page.setViewportSize(UPRIGHT);
    await yard.locator('[data-of="main"]').tap();
    await page.waitForTimeout(500);
    await shot(page, `sheet-${scheme}`);
  });
});

test("they walk, stay apart and on the screen, also after turning the phone", async ({ phone, page }) => {
  await phone.open();
  const yard = phone.t3.frame("page", "superagents"), first = await watch(yard, 70);
  expect(wrong(first)).toEqual([]);
  // Who walks depends on where there is room, but somebody always does.
  expect(moved(first).length).toBeGreaterThan(0);
  await page.setViewportSize(SIDEWAYS);
  await page.waitForTimeout(300);
  const second = await watch(yard, 40);
  expect(wrong(second)).toEqual([]);
  expect(second.width).toBe(SIDEWAYS.width);
});

test("a press on one that walks opens it; back closes that, the chat opens, and back is this page again", async ({ phone, page, crew }) => {
  await phone.open();
  const yard = phone.t3.frame("page", "superagents"), sheet = yard.locator("#sheet"), main = yard.locator('[data-of="main"]');
  // The same sheet for everyone, also where the chat is all there is. It walks meanwhile, so the finger goes where it is now.
  const at = async (of: string) => { const box = (await yard.locator(`[data-of="${of}"]`).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };
  await expect.poll(async () => { const one = await at("beta-team"); await page.waitForTimeout(150); const two = await at("beta-team"); return Math.hypot(one[0] - two[0], one[1] - two[1]); }, { intervals: [50], timeout: 12_000 }).toBeGreaterThan(3);
  await page.touchscreen.tap(...(await at("beta-team")));
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Open chat" }).tap();
  await expect.poll(() => phone.t3.isOpen("login")).toBe(true);
  await expect(page.locator("[data-mod-page]")).toHaveCount(0);
  await back(page);
  await expect(main).toBeVisible();
  await main.tap();
  await expect(sheet).toBeVisible();
  await back(page);
  await expect(sheet).toBeHidden();
  await expect(main).toBeVisible();
  await main.tap();
  await sheet.getByRole("button", { name: "Close" }).tap();
  await expect(sheet).toBeHidden();
  await main.tap();
  await sheet.getByRole("button", { name: "Open chat" }).tap();
  await expect.poll(() => phone.t3.isOpen("alpha")).toBe(true);
  // One step back, not two.
  await back(page);
  await expect(main).toBeVisible();
  await expect(sheet).toBeHidden();
  await main.tap();
  await sheet.getByRole("button", { name: /Words for the settings/ }).tap();
  await expect.poll(() => phone.t3.isOpen("alpha3")).toBe(true);
  void crew;
});

test("a decision in the sheet leads to the Decisions page with this superagent's, and back is this page", async ({ phone, page, desk }) => {
  desk.write("decisions", "index.html", '<!doctype html><script src="@page.js"></script><pre id="out"></pre><script type="module">t3.onOpen(({ thread }) => { out.textContent = thread?.threadId ?? "none"; });</script>');
  desk.write("decisions", "mod.json", JSON.stringify({ api: 1, title: "Decisions", icon: "inbox", version: "1", places: { page: "index.html" } }));
  await phone.open();
  const yard = phone.t3.frame("page", "superagents");
  await expect(page.locator("[data-mod-start=superagents]")).toHaveAttribute("aria-label", "Superagents (4)");
  await yard.locator('[data-of="main"]').tap();
  await yard.locator("#sheet").getByRole("button", { name: "Merge the new panel?" }).tap();
  await expect(phone.t3.frame("page", "decisions").locator("#out")).toHaveText(world().threads.alpha);
  await back(page);
  await expect(yard.locator('[data-of="main"]')).toBeVisible();
  await expect(yard.locator("#sheet")).toBeHidden();
});

test("a decision that arrives while he looks: it comes to the front and waves; an open sheet has it, too", async ({ phone, page, crew }) => {
  await phone.open();
  const yard = phone.t3.frame("page", "superagents"), job = yard.locator('[data-of="jobs"]');
  await expect(job.locator("small")).toHaveText("Idle");
  await crew.change({ ...FOUR, jobs: { ...FOUR.jobs!, decisions: ["Take the call on Monday?"] } });
  await expect(job.locator("small")).toHaveText("1 decision");
  await expect(job.locator(".count")).toHaveText("1");
  await expect(job).toHaveAttribute("aria-label", "Jobs, 1 decision");
  // In the row at the bottom.
  await expect.poll(async () => { const { looks, height } = await watch(yard, 1); return looks[0]!.find((one) => one.of === "jobs")!.bottom / height; }, { timeout: 15_000 }).toBeGreaterThan(.9);
  expect(wrong(await watch(yard, 10))).toEqual([]);
  await expect(job.locator(".bot.waiting")).toBeVisible();
  await job.tap();
  await crew.change({ ...FOUR, jobs: { ...FOUR.jobs!, decisions: ["Take the call on Monday?", "Answer the other one first?"] } });
  await expect(yard.locator("#sheet").getByRole("button", { name: "Answer the other one first?" })).toBeVisible();
  await page.waitForTimeout(200);
  await shot(page, "sheet-one");
});

test.describe("less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("they stand still in tidy rows", async ({ phone, page }) => {
    await phone.open();
    const yard = phone.t3.frame("page", "superagents"), seen = await watch(yard, 40);
    expect(wrong(seen)).toEqual([]); expect(moved(seen)).toEqual([]);
    expect(await yard.locator("#yard").evaluate(() => document.getAnimations().length)).toBe(0);
    const [a, b, c, d] = seen.looks[0]!;
    expect([a!.y, a!.x, b!.x]).toEqual([b!.y, c!.x, d!.x]);
    await shot(page, "still");
  });
});

test("while it isn't seen, nothing moves and nothing waits to", async ({ phone, page }) => {
  await phone.open();
  const yard = phone.t3.frame("page", "superagents"), show = (state: string) => yard.locator("#yard").evaluate((_, state) => { Object.defineProperty(document, "hidden", { value: state === "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, state);
  await page.waitForTimeout(1500);
  await show("hidden");
  const running = () => yard.locator("#yard").evaluate(() => document.getAnimations().filter((one) => one.playState === "running").length);
  expect(await running()).toBe(0);
  const still = await watch(yard, 50);
  expect(moved(still)).toEqual([]);
  expect(await running()).toBe(0);
  await show("visible");
  await expect.poll(running, { timeout: 8000 }).toBeGreaterThan(0);
});

test.describe("eight, with long names", () => {
  test.use({ agents: EIGHT });
  test("all fit, apart, and large enough for a thumb", async ({ phone, page }) => {
    await phone.open();
    const yard = phone.t3.frame("page", "superagents");
    await expect(yard.locator(".one")).toHaveCount(8);
    const seen = await watch(yard, 60);
    expect(wrong(seen)).toEqual([]);
    for (const { x, y, right, bottom } of seen.looks[0]!) { expect(right - x).toBeGreaterThan(64); expect(bottom - y).toBeGreaterThan(64); }
    await shot(page, "eight");
    await page.setViewportSize(SIDEWAYS);
    await page.waitForTimeout(400);
    expect(wrong(await watch(yard, 20))).toEqual([]);
    await shot(page, "eight-side");
  });
});
test.describe("one with many workers", () => {
  test.use({ agents: { main: { thread: "alpha", title: long, status: "idle", decisions: Array.from({ length: 9 }, (_, n) => `Question ${n}: which of these should it be, now that the other one didn't fit?`), workers: Object.fromEntries(Array.from({ length: 24 }, (_, n) => [`w${n}`, { title: `Worker ${n} ${n % 5 === 0 ? long : ""}`, status: (["working", "idle", "failed", "waiting-for-you"] as const)[n % 4]!, project: "home" }])) } } });
  test("the sheet scrolls, its rows are tall, and nothing sticks out", async ({ phone, page }) => {
    await phone.open();
    const yard = phone.t3.frame("page", "superagents"), sheet = yard.locator("#sheet");
    await yard.locator(".one").tap();
    await expect(sheet.locator(".row")).toHaveCount(3 + 24);
    await page.waitForTimeout(300);
    await shot(page, "many");
    await sheet.getByRole("button", { name: "Show all 9" }).tap();
    await expect(sheet.locator(".row")).toHaveCount(9 + 24);
    const small = await sheet.evaluate((box) => [...box.querySelectorAll("button")].filter((one) => one.getBoundingClientRect().height < 44 || one.getBoundingClientRect().width < 44).map((one) => one.textContent));
    expect(small).toEqual([]);
    expect(await sheet.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
    await sheet.locator(".row").last().scrollIntoViewIfNeeded();
    await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport();
    await shot(page, "many-end");
  });
});
test.describe("nobody", () => {
  test.use({ agents: {} });
  test("says what will be here", async ({ phone, page, crew }) => {
    await phone.open();
    const yard = phone.t3.frame("page", "superagents");
    await expect(yard.getByText("No superagents yet")).toBeVisible();
    await shot(page, "nobody");
    await crew.change({ main: FOUR.main! });
    await expect(yard.locator(".one")).toHaveCount(1);
    await expect(yard.locator(".empty")).toHaveCount(0);
  });
});
