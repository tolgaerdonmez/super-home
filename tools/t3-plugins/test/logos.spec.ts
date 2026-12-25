// The project's logo in a worker's row, and the border around it that says the worker's state.
import fs from "node:fs";
import path from "node:path";
import { type Desk, expect, type T3Page, test as base, world } from "../.forge/tests/support/desk.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods/superagents");
interface Agents { add(name: string, lead: string, workers?: string[]): void }
const test = base.extend<{ agents: Agents }>({
  mods: [[], { option: true }],
  thread: "login",
  agents: [async ({ desk }, use) => {
    const root = path.join(desk.home, "home-copy"), { threads } = world();
    const add = (name: string, lead: string, workers: string[] = []) => { const folder = path.join(root, "agents", name); fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, "threads.json"), JSON.stringify({ active: { id: `t3:${lead}` }, workers: Object.fromEntries(workers.map((id) => [id, {}])) })); };
    add("main", threads.alpha, [threads.alpha1, threads.alpha2]);
    add("side", threads.beta, [threads.beta1]);
    add("shelf", threads.libraries);
    desk.data("superagents", "settings.json", { home: root });
    fs.cpSync(OWN, path.join(desk.own, "superagents"), { recursive: true });
    await use({ add });
  }, { auto: true }],
});
const surface = (t3: T3Page, name: ThreadName) => t3.row(name).locator("[data-sidebar-row]");

import { asked } from "./rows.ts";
import { thread } from "../.forge/cli/stand/stand.ts";
const { clean, DEFAULTS, hiddenOf, move } = await import(path.join(OWN, "layout.js"));
type Row = { top: string[]; middle: string[]; bottom: string[]; density: string };
const worker = (raw: unknown): Row => clean(raw).worker;
const STATES = ["working", "waiting-for-you", "failed", "idle"] as const, WORDS = { working: "working", "waiting-for-you": "waiting for you", failed: "failed", idle: "idle" };

base("rows saved before there were logos get one in the dot's place; left out later, it stays out and the dot is back", () => {
  expect(worker(null)).toEqual(DEFAULTS.worker);
  expect(worker("broken")).toEqual(DEFAULTS.worker);
  expect(worker({ worker: { top: ["title", "state:dot", "time"] } }).top).toEqual(["title", "logo", "time"]);
  expect(worker({ worker: { top: ["title"], bottom: ["state:words", "project"] } })).toMatchObject({ top: ["logo", "title"], bottom: ["state:words", "project"] });
  expect(worker({ worker: { top: ["time"], middle: ["title"] } }).middle).toEqual(["logo", "title"]);
  const without = clean({ logos: true, worker: { top: ["title", "time"] } });
  expect(without.worker.top).toEqual(["state:dot", "title", "time"]);
  // Saved and read again it stays as it is, and nobody else's start changes.
  expect(clean(JSON.parse(JSON.stringify(without)))).toEqual(without);
  expect(clean(null)).toEqual(clean(DEFAULTS));
  expect(clean({ lead: { top: ["title"] } }).lead.top).toEqual(["title"]);
});
base("in the settings the logo and the dot take each other's place, and the state never goes", () => {
  const start = worker(null), hidden = move(start, { line: "top", at: 0, token: "logo" }, "hidden", 0, "worker");
  expect(hidden.top).toEqual(["state:dot", "title", "time", "harness:icon"]);
  expect(hiddenOf("worker", hidden)).toContain("logo");
  expect(move(hidden, { line: "top", at: 0, token: "state:dot" }, "hidden", 0, "worker")).toBe(hidden);
  expect(move(hidden, { line: "hidden", at: 0, token: "logo" }, "bottom", 0, "worker")).toMatchObject({ top: ["title", "time", "harness:icon"], bottom: ["logo"] });
  const words = { ...start, bottom: ["state:words"] };
  expect(move(words, { line: "top", at: 0, token: "logo" }, "hidden", 0, "worker").top).toEqual(["title", "time", "harness:icon"]);
  // A superagent's state can still be left out.
  expect(move(clean(null).lead, { line: "bottom", at: 0, token: "state:words" }, "hidden", 0, "lead").bottom).not.toContain("state:words");
});
base("every state has its border and its words; superagents have no logo", async () => {
  const threads = [thread("Lead"), ...STATES.map((status) => thread(status, { status, project: "garden" }))], { items } = await asked(OWN, { teams: [{ name: "main", lead: "Lead", workers: [...STATES] }], threads });
  expect(items[0]!.html).not.toContain('class="logo');
  for (const status of STATES) {
    const html = items.find((one) => one.id === `e:${status}`)!.html!;
    expect(html).toContain(`<span class="logo ${status}" role="img" aria-label="garden · ${WORDS[status]}" title="garden · ${WORDS[status]}">`);
    if (status === "waiting-for-you" || status === "failed") expect(html).toMatch(new RegExp(`<b class="${status}">${status === "failed" ? "failed" : "waiting"}</b>`));
  }
});

const logo = (t3: T3Page, name: ThreadName) => t3.row(name).locator(".logo");
/** The sample has two states; this gives the workers of alpha any. */
const say = (desk: Desk, states: Partial<Record<ThreadName, string>>) => desk.edit("superagents", "threads.js", (code) => code.replace("  list(threads, view) {", `  list(threads, view) {\n    const said = ${JSON.stringify(Object.fromEntries(Object.entries(states).map(([name, state]) => [world().threads[name as ThreadName], state])))};\n    threads = threads.map((one) => ({ ...one, status: said[one.threadId] ?? one.status }));`));
test.describe("in T3 Code", () => {
  test.beforeEach(async ({ t3 }) => { await expect(t3.page.locator("li[data-mod-row]")).toHaveCount(6); });
  test("it is T3 Code's logo, stands still in every state, and its border is never cut off", async ({ t3, desk }) => {
    for (const density of ["compact", "normal", "roomy"]) {
      desk.data("superagents", "rows.json", { logos: true, worker: { ...DEFAULTS.worker, density } });
      await expect(t3.row("alpha1").locator(`.worker.${density}`)).toBeVisible();
      const boxes: object[] = [];
      for (const state of STATES) {
        const undo = say(desk, { alpha1: state });
        await expect(logo(t3, "alpha1")).toHaveClass(`logo ${state}`);
        await expect(t3.row("alpha1").locator('[slot="t3-project"] > *').first()).toBeVisible();
        const seen = await logo(t3, "alpha1").evaluate((one) => {
          const box = one.getBoundingClientRect(), style = getComputedStyle(one), row = one.closest(".worker")!.getBoundingClientRect(), dot = document.createElement("i"), out = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
          dot.className = one.className.replace("logo ", ""); one.closest(".worker")!.append(dot);
          const color = getComputedStyle(dot).backgroundColor; dot.remove();
          return { box: { x: box.x, top: box.y - row.y, width: box.width, height: box.height, row: row.height }, fits: box.top - out >= row.top - .01 && box.bottom + out <= row.bottom + .01 && box.left - out >= row.left, border: Number.parseFloat(style.outlineWidth), same: style.outlineColor === color };
        });
        boxes.push(seen.box);
        expect(seen.fits).toBe(true);
        if (state === "idle") expect(seen.border).toBe(0); else { expect(seen.border).toBeGreaterThanOrEqual(1); expect(seen.same).toBe(true); }
        undo();
        await expect(t3.page.locator("li[data-mod-row]")).toHaveCount(6);
      }
      expect(new Set(boxes.map((box) => JSON.stringify(box))).size).toBe(1);
      expect(boxes[0]).toMatchObject({ width: 16, height: 16 });
    }
    await expect(t3.row("alpha").locator(".logo")).toHaveCount(0);
  });
  test("in the settings it can be left out and taken back, by the keys too", async ({ t3, desk, page }) => {
    await t3.rowsRest();
    await t3.openMenus();
    await page.getByRole("button", { name: "Customize…" }).click();
    const box = page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe"), chip = box.getByRole("button", { name: "Project logo", exact: true });
    await box.getByRole("tab", { name: "Workers" }).click();
    await expect(box.getByRole("group", { name: "Top", exact: true }).getByRole("button", { name: "Project logo" })).toBeVisible();
    await chip.focus();
    for (let n = 0; n < 3; n++) await page.keyboard.press("ArrowDown");
    await expect(box.getByRole("group", { name: "Hidden", exact: true }).getByRole("button", { name: "Project logo" })).toBeVisible();
    await expect(logo(t3, "alpha2")).toHaveCount(0);
    await expect(t3.row("alpha2").locator("i.waiting-for-you")).toBeVisible();
    await expect.poll(() => desk.readData("superagents", "rows.json")).toMatchObject({ logos: true });
    await page.reload();
    await expect(t3.row("alpha2").locator("i.waiting-for-you")).toBeVisible();
    await expect(logo(t3, "alpha2")).toHaveCount(0);
  });
});
