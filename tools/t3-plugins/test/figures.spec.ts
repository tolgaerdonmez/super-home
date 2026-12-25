// The superagents' figures: in the list, in their chats, and what the settings do to them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type Desk, expect, type T3Page, test as base, world } from "../.forge/tests/support/desk.ts";
import { thread } from "../.forge/cli/stand/stand.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";
import { asked } from "./rows.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods/superagents"), LOOK = path.join(HOME, "tmp/t3-plugins/look");
const { bot, cast, MARKS } = await import(path.join(OWN, "bots.js")) as { bot: (look: string, status: string, options?: object) => string; cast: (names: string[]) => Map<string, string>; MARKS: object };
const STATES = { working: "working", "waiting-for-you": "waiting", failed: "failed", idle: "idle" } as const;

{
  const test = base, lead = (n: number, status: keyof typeof STATES = "idle") => thread(`Lead ${n}`, { threadId: `l${n}`, id: `e:l${n}`, status }), team = (n: number) => ({ name: `team-${n}`, lead: `l${n}`, workers: [] });
  const htmls = async (threads: ReturnType<typeof lead>[], figures?: object) => (await asked(OWN, { teams: threads.map((_, n) => team(n)), threads, figures })).items.map((one) => one.html!);
  test("every state has its pose, and the words stay", async () => {
    const all = Object.keys(STATES) as (keyof typeof STATES)[], drawn = await htmls(all.map((status, n) => lead(n, status)));
    for (const [n, status] of all.entries()) { expect(drawn[n]).toContain(`class="bot ${STATES[status]}`); expect(drawn[n]).toMatch(/class="cut state"/); }
  });
  test("one that rests while its workers work watches them, and its words stay", async () => {
    const pose = async (own: keyof typeof STATES, ...workers: (keyof typeof STATES)[]) => {
      const under = workers.map((status, n) => thread(`W${n}`, { threadId: `w${n}`, id: `e:w${n}`, status }));
      return (await asked(OWN, { teams: [{ ...team(0), workers: under.map((one) => one.threadId) }], threads: [lead(0, own), ...under] })).items[0]!.html!;
    };
    expect(await pose("idle", "idle", "working")).toMatch(/class="bot watching[\s\S]*1 working/);
    expect(await pose("idle", "idle", "waiting-for-you")).toContain('class="bot idle');
    expect(await pose("idle")).toContain('class="bot idle');
    // Its own state goes first.
    for (const own of ["working", "waiting-for-you", "failed"] as const) expect(await pose(own, "working")).toContain(`class="bot ${STATES[own]}`);
  });
  test("the server part tells the chat whose workers work, once for each change", async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "busy-")), folder = path.join(data, "agents/main"), sent: unknown[] = [];
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "threads.json"), JSON.stringify({ active: { id: "t3:boss" }, workers: { w1: {}, w2: {} } }));
    fs.writeFileSync(path.join(data, "settings.json"), JSON.stringify({ home: data }));
    try {
      const code = path.join(data, "code");
      fs.cpSync(OWN, code, { recursive: true });
      fs.writeFileSync(path.join(code, "package.json"), '{"type":"module"}');
      const { default: start } = await import(path.join(code, "server.js")) as { default: (host: object) => unknown };
      let say: (list: object[]) => void = () => {};
      start({ dataDir: data, watch: (_: string, run: () => void) => run(), send: (topic: string, value: unknown) => { if (topic === "busy") sent.push(value); }, threads: (run: typeof say) => { say = run; } });
      say([{ threadId: "w1", status: "working" }, { threadId: "other", status: "working" }]);
      say([{ threadId: "w1", status: "working" }, { threadId: "w2", status: "working" }]);
      say([{ threadId: "w1", status: "idle" }]);
      expect(sent).toEqual([[], ["boss"], []]);
    } finally { fs.rmSync(data, { recursive: true, force: true }); }
  });
  test("what was chosen is drawn; switched off, the letter is back", async () => {
    expect((await htmls([lead(0)], { looks: { "team-0": "star:yellow" } }))[0]).toContain('stroke="#f7b500"');
    expect((await htmls([lead(0)], { looks: { "team-0": "no:such" } }))[0]).toContain("<svg class=\"bot");
    const off = (await htmls([lead(0, "working")], { figures: false }))[0]!;
    expect(off).toContain('<b class="face"');
    expect(off).not.toContain("<svg class=\"bot");
  });
  test("by themselves: never, always, or a third of them at a time", async () => {
    const ten = Array.from({ length: 10 }, (_, n) => lead(n, n % 2 ? "working" : "waiting-for-you"));
    const moving = async (activity: string) => (await htmls(ten, { activity })).filter((html) => / (rare|always)\b/.test(html)).length;
    expect(await moving("off")).toBe(0);
    expect(await moving("always")).toBe(10);
    expect([3, 4]).toContain(await moving("rare"));
  });
  test("a superagent that works stays in its place in the list, with its workers", async () => {
    const heads = [0, 1, 2, 3].map((n) => lead(n)), away = (n: number) => ({ ...heads[n]!, status: "working" as const, section: "working" as const });
    const ids = async (threads: object[][]) => (await asked(OWN, { teams: heads.map((_, n) => team(n)), threads: threads.at(-1) as never, before: threads.slice(0, -1) as never })).items;
    const order = async (...threads: object[][]) => (await ids(threads)).map((one) => one.id.slice(3)).join("");
    expect(await order(heads)).toBe("0123");
    // T3 Code gives working threads last.
    expect(await order(heads, [heads[0]!, heads[2]!, heads[3]!, away(1)])).toBe("0123");
    expect(await order(heads, [heads[1]!, heads[2]!, heads[3]!, away(0)])).toBe("0123");
    expect(await order(heads, [heads[1]!, away(3), away(2), away(0)])).toBe("0123");
    // Done, it gets T3 Code's place again; never seen before, too.
    expect(await order(heads, [heads[0]!, heads[2]!, heads[3]!, away(1)], [heads[1]!, heads[0]!, heads[2]!, heads[3]!])).toBe("1023");
    expect(await order([heads[0]!, heads[2]!, away(1)])).toBe("021");
    const items = await ids([[heads[0]!, away(1)]]);
    expect(items.map((one) => one.section)).toEqual(["active", "active"]);
    expect((await ids([[{ ...heads[0]!, section: "pinned" }]]))[0]!.section).toBeUndefined();
  });
}

base("the chat draws every state with the same figure as the list, and nothing for others or when switched off", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "beside-")), topics = new Map<string, (value: unknown) => void>();
  fs.cpSync(OWN, folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "package.json"), '{"type":"module"}');
  (globalThis as any).t3 = { api: 1, language: "en", refresh() {}, on: (topic: string, watch: (value: unknown) => void) => { topics.set(topic, watch); } };
  try {
    const { default: mod } = await import(path.join(folder, "beside.js")) as { default: { beside: (one: object) => string | null } }, looks = { main: "star:yellow" };
    topics.get("teams")!([{ name: "main", lead: "l", workers: ["w"] }]);
    topics.get("figures")!({ looks });
    for (const [status, pose] of Object.entries(STATES)) {
      const html = mod.beside(thread("Lead", { threadId: "l", id: `e:${status}`, status: status as keyof typeof STATES }))!;
      expect(html).toContain(`class="bot ${pose}`);
      expect(html).toContain('stroke="#f7b500"');
    }
    // A change moves it here, too; the first sight of a thread is none.
    expect(mod.beside(thread("Lead", { threadId: "l", id: "e:idle", status: "waiting-for-you" }))).toContain("waiting hover fresh");
    expect(mod.beside(thread("Worker", { threadId: "w" }))).toBeNull();
    // The server part says whose workers work.
    for (const [busy, pose] of [[["l"], "watching"], [["other"], "idle"]] as const) { topics.get("busy")!(busy); expect(mod.beside(thread("Lead", { threadId: "l", id: "e:rests", status: "idle" }))).toContain(`class="bot ${pose}`); }
    for (const off of [{ chat: false }, { figures: false }]) { topics.get("figures")!({ looks, ...off }); expect(mod.beside(thread("Lead", { threadId: "l" }))).toBeNull(); }
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

const RUNNING = (host: Element) => host.shadowRoot!.getAnimations({ subtree: true } as never).filter((one) => one.playState === "running").length;
const running = (place: Locator) => place.locator("[data-mod-markup]").evaluate(RUNNING);
const inRow = (t3: T3Page, name: ThreadName) => t3.row(name).locator("svg.bot"), inChat = (page: Page) => page.locator("[data-mod-drawing=superagents]");
class Agents {
  readonly root: string;
  constructor(root: string) { this.root = root; }
  team(agent: string, lead: ThreadName, ...workers: ThreadName[]) {
    const file = path.join(this.root, `agents/${agent}/threads.json`), { threads } = world();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ active: { id: `t3:${threads[lead]}` }, workers: Object.fromEntries(workers.map((name) => [threads[name], {}])) }));
  }
}
const test = base.extend<{ agents: Agents; saved: object | null }>({
  mods: [[], { option: true }], thread: ["alpha", { option: true }],
  saved: [{ activity: "off", looks: { main: "and:orange", asks: "star:yellow" } }, { option: true }],
  agents: [async ({ desk, saved }, use) => {
    const agents = new Agents(path.join(desk.home, "home-copy"));
    agents.team("main", "alpha", "alpha1");
    agents.team("asks", "alpha2");
    agents.team("side", "libraries");
    desk.data("superagents", "settings.json", { home: agents.root });
    if (saved) desk.data("superagents", "figures.json", saved);
    fs.cpSync(OWN, path.join(desk.own, "superagents"), { recursive: true });
    await use(agents);
  }, { auto: true }],
});
const kept = (desk: Desk) => desk.readData("superagents", "figures.json") as { looks: Record<string, string> } & Record<string, unknown>;
const text = (page: Page) => page.locator('[data-message-role="assistant"] [data-thread-find-text]').last();
async function settings(t3: T3Page) {
  await t3.openMenus();
  await t3.page.getByRole("button", { name: "Customize…" }).click();
  const box = t3.page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
  await box.getByRole("tab", { name: "Figures" }).click();
  await expect(box.getByRole("switch", { name: "Show figures" })).toBeVisible();
  return box;
}

test("each superagent has its figure in the list and in its own chat, a worker has none", async ({ t3, page, desk }) => {
  await expect(inRow(t3, "alpha")).toHaveClass(/^bot idle hover$/);
  await expect(inRow(t3, "alpha2")).toHaveClass(/^bot waiting/);
  await expect(t3.row("alpha1").locator("svg.bot, .face")).toHaveCount(0);
  await expect(inChat(page).locator("svg.bot")).toHaveClass(/^bot idle/);
  const colors = async (one: Locator) => new Set(await one.locator("path").evaluateAll((all) => all.map((path) => path.getAttribute("stroke"))));
  expect(await colors(inRow(t3, "alpha"))).toContain("#ff6a3d");
  expect(await colors(inChat(page).locator("svg.bot"))).toContain("#ff6a3d");
  // The one without a choice got one, and it is written down.
  expect(kept(desk).looks).toMatchObject({ main: "and:orange", asks: "star:yellow", side: expect.stringMatching(/^\w+:\w+$/) });
  await t3.rowsRest();
  await t3.row("alpha1").locator("[data-sidebar-row]").click();
  await expect.poll(() => t3.isOpen("alpha1")).toBe(true);
  await expect(text(page)).toBeVisible();
  await expect(inChat(page)).toHaveCount(0);
});

test("a figure that was given stays when others come, and a broken file is left alone", async ({ t3, desk, agents }) => {
  await expect(inRow(t3, "libraries")).toBeVisible();
  const { side } = kept(desk).looks;
  for (const [name, lead] of [["a-first", "notes"], ["zz-last", "login"]] as const) agents.team(name, lead);
  await expect(inRow(t3, "notes")).toBeVisible();
  await expect(inRow(t3, "login")).toBeVisible();
  const { looks } = kept(desk);
  expect(looks.side).toBe(side);
  expect(new Set(Object.values(looks).map((look) => look.split(":")[0])).size).toBe(5);
  desk.data("superagents", "figures.json", "{ half");
  agents.team("later", "card");
  await expect(inRow(t3, "card")).toBeVisible();
  expect(fs.readFileSync(path.join(desk.home, "data/superagents/figures.json"), "utf8")).toBe("{ half");
});

test("the mouse anywhere on the row moves it, and only as long as it is there", async ({ t3, page, desk }) => {
  await expect(inRow(t3, "alpha2")).toBeVisible();
  await page.mouse.move(700, 5);
  await expect.poll(() => running(t3.row("alpha2"))).toBe(0);
  const row = (await t3.row("alpha2").boundingBox())!;
  await page.mouse.move(row.x + row.width - 20, row.y + row.height / 2);
  await expect.poll(() => running(t3.row("alpha2"))).toBeGreaterThan(0);
  expect(await running(t3.row("alpha"))).toBe(0);
  desk.data("superagents", "figures.json", { ...kept(desk), hover: false });
  await expect.poll(() => running(t3.row("alpha2"))).toBe(0);
  await expect(inRow(t3, "alpha2")).toBeVisible();
});

test.describe("a new state", () => {
  test.use({ thread: "replies" });
  test("moves it for a moment, in the list and in the chat, then it rests", async ({ t3, page, agents }) => {
    agents.team("answers", "replies");
    await expect(inRow(t3, "replies")).toHaveClass("bot idle hover");
    await expect(inChat(page)).toBeVisible();
    // Every frame until it is done: the row never leaves its place, not even for a moment.
    const id = world().threads.replies;
    await page.evaluate((id) => {
      const seen = ((window as any).seen = new Set<string>()), chat = ((window as any).seenInChat = new Set<string>());
      const look = () => { const row = document.querySelector(`li[data-thread-item$="${id}"]`); for (const box of document.querySelectorAll("[data-mod-drawing] [data-mod-markup]")) chat.add(box.shadowRoot?.querySelector("svg.bot")?.classList[1] ?? "none"); seen.add(row ? `${row.getAttribute("data-sidebar-section")} ${Math.round(row.getBoundingClientRect().top)} ${row.querySelector("[data-mod-markup]")?.shadowRoot?.querySelector("svg.bot")?.classList[1]}` : "gone"); requestAnimationFrame(look); };
      look();
    }, id);
    await t3.writingBox().click();
    await page.keyboard.type("Go on");
    await page.keyboard.press("Enter");
    await page.mouse.move(700, 5);
    await expect(inRow(t3, "replies")).toHaveClass(/fresh/);
    // Running, it is in sight: not in T3 Code's folded section, and in the chat.
    await expect(inRow(t3, "replies")).toHaveClass(/working/);
    await expect(t3.row("replies")).toBeVisible();
    // The sample agent may be done before a look from outside comes, so every frame counts here, too.
    await expect.poll(() => page.evaluate(() => [...((window as any).seenInChat as Set<string>)])).toContain("working");
    await expect(inRow(t3, "replies")).toHaveClass(/^bot idle hover$/, { timeout: 20_000 });
    await expect(inChat(page).locator("svg.bot")).toHaveClass(/^bot idle hover$/, { timeout: 20_000 });
    expect(await running(t3.row("replies"))).toBe(0);
    const seen = await page.evaluate(() => [...((window as any).seen as Set<string>)]);
    // Done, T3 Code has it first; that is its order for everybody.
    expect(seen.filter((one) => !one.startsWith("active"))).toEqual([]);
    expect(seen.filter((one) => one.endsWith("working")), seen.join(", ")).toHaveLength(1);
  });
});

test("every switch in the settings does what it says, is saved, and the list follows", async ({ t3, page, desk }) => {
  await expect(inChat(page)).toBeVisible();
  const box = await settings(t3), press = (name: string) => box.getByRole("switch", { name }).click(), with43 = (await text(page).boundingBox())!.x;
  await press("Show in the superagent's chat");
  await expect(inChat(page)).toHaveCount(0);
  expect((await text(page).boundingBox())!.x).toBe(with43 - 43);
  await expect(inRow(t3, "alpha")).toBeVisible();
  await press("Move under the mouse");
  await expect(inRow(t3, "alpha")).not.toHaveClass(/hover/);
  await press("Move when the state changes");
  await box.getByRole("radio", { name: "Always" }).click();
  await expect(inRow(t3, "alpha")).toHaveClass(/always/);
  await expect.poll(() => running(t3.row("alpha"))).toBeGreaterThan(0);
  expect(kept(desk)).toMatchObject({ figures: true, activity: "always", hover: false, change: false, chat: false });
  const high = (await t3.row("alpha").boundingBox())!.height;
  await press("Show figures");
  await expect(inRow(t3, "alpha")).toHaveCount(0);
  await expect(t3.row("alpha").locator(".face")).toHaveText("A");
  expect((await t3.row("alpha").boundingBox())!.height).toBe(high);
  // Nothing to set while there are none, except to have them back.
  await expect(box.getByRole("switch", { name: "Move under the mouse" })).toBeDisabled();
  await expect(box.getByRole("button", { name: /^Choose a figure/ }).first()).toBeDisabled();
  await press("Show figures");
  await expect(inRow(t3, "alpha")).toHaveClass(/always/);
  await page.reload();
  await expect(inRow(t3, "alpha")).toHaveClass("bot idle always");
});

test("a sign and a color are chosen by mouse and by keyboard, for one alone", async ({ t3, page, desk }) => {
  const box = await settings(t3), before = kept(desk).looks;
  await box.getByRole("button", { name: "Choose a figure for Alpha lead" }).click();
  await expect(box.getByRole("radiogroup", { name: "Sign" }).getByRole("radio")).toHaveCount(Object.keys(MARKS).length);
  await box.getByRole("radio", { name: "#", exact: true }).click();
  await box.getByRole("radio", { name: "blue" }).click();
  await expect.poll(() => kept(desk).looks).toEqual({ ...before, main: "hash:blue" });
  await expect(inRow(t3, "alpha").locator('[stroke="#5b8cff"]').first()).toBeAttached();
  await expect(inChat(page).locator('[stroke="#5b8cff"]').first()).toBeAttached();
  await page.keyboard.press("ArrowRight");
  await expect(box.getByRole("radio", { name: "pink" })).toBeFocused();
  await expect(box.getByRole("radio", { name: "pink" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Shift+Tab");
  await expect(box.getByRole("radio", { name: "#", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => kept(desk).looks.main).toBe("star:pink");
  await expect(box.locator(".said")).toHaveText("Alpha lead: *, pink");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(box.getByRole("radiogroup", { name: "Sign" })).toHaveCount(0);
  // The other tabs still work.
  await box.getByRole("tab", { name: "Workers" }).click();
  await expect(box.getByRole("group", { name: "Top", exact: true })).toBeVisible();
});

test("quick choices stand, however late the server part tells of the earlier ones", async ({ t3, page, desk }) => {
  desk.edit("superagents", "server.js", (code) => code.replace('send("figures", next)', 'setTimeout(() => send("figures", next), 500)'));
  await expect(inRow(t3, "alpha")).toBeVisible();
  const box = await settings(t3), body = box.locator("body");
  await page.waitForTimeout(800); // the first state comes late as well
  await box.getByRole("button", { name: "Choose a figure for Alpha lead" }).click();
  await box.getByRole("radio", { name: "blue" }).click();
  await page.waitForTimeout(1200);
  await body.evaluate((all) => {
    const now = () => all.querySelector('.tints [aria-checked="true"]')?.getAttribute("aria-label") ?? "", seen = ((window as never as { seen: string[] }).seen = [now()]);
    new MutationObserver(() => { if (now() !== seen.at(-1)) seen.push(now()); }).observe(all, { childList: true, subtree: true });
  });
  for (const key of ["ArrowRight", "ArrowLeft", "ArrowRight"]) { await page.keyboard.press(key); await page.waitForTimeout(150); }
  await page.waitForTimeout(1200);
  expect(await body.evaluate(() => (window as never as { seen: string[] }).seen)).toEqual(["blue", "pink", "blue", "pink"]);
  expect(kept(desk).looks.main).toMatch(/:pink$/);
});

// Its thread is used by no other check: they all share T3 Code's server.
test("a superagent that was settled elsewhere stands in its place with its figure, and can't be settled here", async ({ t3, page, agents }) => {
  const choose = async (item: RegExp) => { await t3.rowsRest(); await t3.row("beta1").locator("[data-sidebar-row]").click({ button: "right" }); await page.getByRole("menuitem", { name: item }).first().click(); };
  await choose(/^settle/i);
  await expect(t3.row("beta1")).toHaveCount(0);
  try {
    // As if the phone or an agent had settled a superagent.
    agents.team("done", "beta1");
    await expect(inRow(t3, "beta1")).toBeVisible();
    await expect(t3.row("beta1")).toHaveAttribute("data-sidebar-section", "active");
  } finally {
    // Somebody else's again, it goes down to the settled ones, where it can be taken back. All checks share the server.
    agents.team("done", "beta2");
    await expect(inRow(t3, "beta1")).toHaveCount(0);
    if (await t3.row("beta1").count() === 0) await page.getByRole("button", { name: /^Settled/ }).click();
    await choose(/un-?settle/i);
  }
  agents.team("done", "beta1");
  await expect(inRow(t3, "beta1")).toBeVisible();
  await t3.rowsRest();
  await t3.row("beta1").locator("[data-sidebar-row]").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /rename/i })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /settle|snooze|archive/i })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test.describe("reduce motion", () => {
  test.use({ surface: "browser", contextOptions: { reducedMotion: "reduce" }, saved: { activity: "always" } });
  test("wins over everything", async ({ t3 }) => {
    await expect(inRow(t3, "alpha2")).toHaveClass(/always/);
    await t3.row("alpha2").hover();
    expect(await running(t3.row("alpha2"))).toBe(0);
    await expect((await settings(t3)).getByText("Your computer asks for less motion")).toBeVisible();
  });
});

test("a row is as high as with the letter, at every density", async ({ t3, desk }) => {
  const height = async () => (await t3.row("alpha").boundingBox())!.height;
  for (const density of ["compact", "normal", "roomy"]) {
    desk.data("superagents", "rows.json", { lead: { top: ["title"], density } });
    desk.data("superagents", "figures.json", { ...kept(desk), figures: true });
    await expect(t3.row("alpha").locator(`.lead.${density} svg.bot`)).toBeVisible();
    const high = await height();
    desk.data("superagents", "figures.json", { ...kept(desk), figures: false });
    await expect(t3.row("alpha").locator(`.lead.${density} .face`)).toBeVisible();
    expect(await height(), density).toBeCloseTo(high, 2);
  }
});

/** Every sign in every state, at the ends of its movement, in the real styles: what would the edge of its place cut? */
test("no figure is cut off, in a row of any density or in the chat", async ({ page }) => {
  const css = { list: fs.readFileSync(path.join(OWN, "threads.css"), "utf8"), chat: fs.readFileSync(path.join(OWN, "beside.css"), "utf8") };
  const all = (size: number, wrap: (html: string) => string) => Object.keys(MARKS).flatMap((mark) => Object.keys(STATES).map((status) => wrap(bot(`${mark}:blue`, status, { size, settings: { activity: "always" } })))).join("");
  const over: Record<string, unknown> = {};
  for (const [name, style, size, wrap] of [
    ["compact", css.list, 22, (html: string) => `<div class="cell"><div class="lead compact"><span class="figure">${html}</span><div class="lines"></div></div></div>`],
    ["normal", css.list, 28, (html: string) => `<div class="cell"><div class="lead normal"><span class="figure">${html}</span><div class="lines"></div></div></div>`],
    ["chat", css.chat, 30, (html: string) => `<div class="cell" style="width:43px;height:34px"><span class="figure">${html}</span></div>`],
  ] as const) {
    await page.setContent(`<style>.cell{float:left;width:60px;margin:4px;background:#222}${style}</style>${all(size, wrap)}`);
    over[name] = await page.evaluate(() => {
      const cut: string[] = [];
      for (const at of [0, 75, 150, 300, 450]) {
        for (const one of document.getAnimations()) { one.pause(); one.currentTime = at; }
        for (const cell of document.querySelectorAll(".cell")) { const edge = cell.getBoundingClientRect(); for (const part of cell.querySelectorAll<SVGGraphicsElement>("path, circle")) { const box = part.getBoundingClientRect(); const by = Math.max(edge.left - box.left, edge.top - box.top, box.right - edge.right, box.bottom - edge.bottom); if (by > 0.5) cut.push(`${cell.querySelector("svg")!.getAttribute("class")} ${part.outerHTML.slice(0, 60)} by ${by.toFixed(1)}`); } }
      }
      return [...new Set(cut)];
    });
  }
  expect(over).toEqual({ compact: [], normal: [], chat: [] });
});
test("the movement is the same in the list and in the chat", () => {
  const moves = (file: string) => { const css = fs.readFileSync(path.join(OWN, file), "utf8"); return css.slice(css.indexOf("/* The movement of bots.js")); };
  expect(moves("beside.css")).toBe(moves("threads.css"));
  expect(moves("beside.css").length).toBeGreaterThan(1000);
  // A flowing movement draws with every frame of the screen, which costs three times as much.
  expect(moves("beside.css")).not.toMatch(/animation: [^;]*(ease|linear)/);
});

test.describe("beside a line above the writing box", () => {
  test.use({ viewport: { width: 1100, height: 560 }, surface: "browser", colorScheme: "dark" });
  test("the figure and what unfolds there stay out of each other's way", async ({ t3, page, desk }) => {
    desk.write("asks-too", "line.html", '<!doctype html><link rel="stylesheet" href="@base.css"><script src="@page.js"></script><p>Which one do you like more?</p><button>The first</button> <button>The second</button>');
    desk.write("asks-too", "server.js", `export default ({ status }) => { status({ count: 1, threads: { ${JSON.stringify(world().threads.alpha)}: { line: "1 decision waits here", action: "Show" } } }); };`);
    desk.write("asks-too", "mod.json", JSON.stringify({ api: 1, title: "Asks", icon: "?", version: "1", places: { line: "line.html" }, server: "server.js" }));
    await expect(inChat(page)).toBeVisible();
    const before = (await text(page).boundingBox())!;
    await page.locator("[data-composer-banner-stack]").getByRole("button", { name: "Show" }).click();
    const open = page.locator('[data-mod-unfolded="asks-too"]');
    await expect(open).toBeVisible();
    const box = (await text(page).boundingBox())!;
    expect([box.x, box.width]).toEqual([before.x, before.width]);
    // It covers the end of the chat, as T3 Code's own notices do, and never stands under the figure.
    const [figure, unfolded] = [(await inChat(page).boundingBox())!, (await open.boundingBox())!];
    expect(figure.y + figure.height <= unfolded.y || figure.y >= unfolded.y + unfolded.height || !(await inChat(page).isVisible())).toBe(true);
    await page.screenshot({ path: path.join(LOOK, "chat-with-line.png") });
  });
});

const NAMES = ["alpha", "alpha1", "alpha2", "alpha3", "beta", "beta2", "card", "notes", "login"] as const;
for (const scheme of ["light", "dark"] as const) test.describe(`looks, ${scheme}`, () => {
  test.use({ colorScheme: scheme, surface: "browser" });
  test("one and ten superagents, the chat and the settings", async ({ t3, page, agents }) => {
    await expect(inChat(page)).toBeVisible();
    await t3.rowsRest();
    await page.screenshot({ path: path.join(LOOK, `figures-few-${scheme}.png`) });
    for (const [n, name] of NAMES.entries()) agents.team(`t${n}`, name);
    fs.rmSync(path.join(agents.root, "agents/main"), { recursive: true });
    fs.rmSync(path.join(agents.root, "agents/asks"), { recursive: true });
    await expect(page.locator("li[data-mod-row] svg.bot")).toHaveCount(10);
    const box = await settings(t3);
    await box.getByRole("button", { name: "Choose a figure for Alpha lead" }).click();
    await expect(box.getByRole("radiogroup", { name: "Sign" })).toBeVisible();
    await t3.rowsRest();
    await page.screenshot({ path: path.join(LOOK, `figures-ten-${scheme}.png`) });
  });
});
