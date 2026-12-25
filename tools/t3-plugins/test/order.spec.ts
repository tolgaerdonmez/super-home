// The superagents' order, their entry in the menu, and T3 Code's buttons in their rows.
import fs from "node:fs";
import path from "node:path";
import { type Desk, expect, type T3Page, test as base, world } from "../.forge/tests/support/desk.ts";
const { DEFAULTS } = await import("../../../orchestrators/t3/mods/superagents/layout.js") as { DEFAULTS: { lead: object; worker: object } };
import type { ThreadName } from "../.forge/tests/support/t3.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods/superagents");
/** Ten superagents, or as many as there are names. */
const LEADS: ThreadName[] = ["alpha", "beta", "libraries"];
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
const heads = async (t3: T3Page) => { const drawn = await t3.page.locator("li[data-mod-row]").evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.threadItem ?? "")); return (await t3.order()).filter((name) => LEADS.includes(name as ThreadName) && drawn.some((id) => id.endsWith(world().threads[name as ThreadName]))); };
const kept = (desk: Desk) => { try { return desk.readData("superagents", "order.json") as string[]; } catch { return null; } };
const NAMES: Record<string, string> = { alpha: "main", beta: "side", libraries: "shelf" };
const pick = async (t3: T3Page, name: ThreadName, entry: string) => {
  await expect(async () => { await surface(t3, name).click({ button: "right", position: { x: 60, y: 12 } }); await expect(t3.page.getByRole("menuitem", { name: entry, exact: true })).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 8000 });
  await t3.page.getByRole("menuitem", { name: entry, exact: true }).click();
};
async function drag(t3: T3Page, name: ThreadName, above: ThreadName) {
  await surface(t3, above).evaluate((one) => one.scrollIntoView({ block: "center" }));
  const from = (await surface(t3, name).boundingBox())!, to = (await surface(t3, above).boundingBox())!, { mouse } = t3.page;
  await mouse.move(from.x + 90, from.y + 12);
  await mouse.down();
  await mouse.move(from.x + 90, from.y, { steps: 3 });
  await mouse.move(from.x + 90, to.y + 22, { steps: 12 });
  await mouse.up();
}
test.beforeEach(async ({ t3 }) => { await expect(t3.page.locator("li[data-mod-row]")).toHaveCount(6); await t3.rowsRest(); });

test("dragging from T3's order, Newest or Name ends in My order, which is saved and outlives a reload", async ({ t3, desk, page }) => {
  for (const sort of ["T3 order", "Newest", "Name"]) {
    await t3.choose("Sort", sort);
    await t3.rowsRest();
    const before = await heads(t3), last = before.at(-1)! as ThreadName, after = [last, ...before.slice(0, -1)];
    await drag(t3, last, before[0]! as ThreadName);
    await expect.poll(() => heads(t3)).toEqual(after);
    await expect.poll(() => kept(desk)).toEqual(after.map((name) => NAMES[name]));
    await t3.openMenus();
    await expect(t3.menu("Sort")).toHaveAccessibleName("Sort: My order");
    await page.keyboard.press("Escape");
    // Its workers went along.
    const all = await t3.order();
    expect(all.slice(all.indexOf("alpha") + 1, all.indexOf("alpha") + 3).toSorted()).toEqual(["alpha1", "alpha2"]);
    expect(await t3.isOpen("login")).toBe(true);
    await t3.rowsRest();
  }
  const mine = await heads(t3);
  await page.reload();
  await expect.poll(() => heads(t3)).toEqual(mine);
});
test("folded ones go along, someone new comes last, and one without a thread keeps their place", async ({ t3, desk, agents }) => {
  await t3.row("alpha").getByRole("button", { name: /hide workers/ }).click();
  await expect(t3.row("alpha1")).toHaveCount(0);
  await pick(t3, (await heads(t3)).at(-1)! as ThreadName, "Move up");
  await expect.poll(() => kept(desk)?.length).toBe(3);
  const mine = await heads(t3);
  agents.add("a-first-by-name", world().threads.notes);
  await expect(t3.row("notes")).toHaveAttribute("data-mod-row", "");
  const all = (await t3.order()).filter((name) => [...LEADS, "notes"].includes(name as ThreadName));
  expect(all).toEqual([...mine, "notes"]);
  // Gone for a while, somebody else moves, back again.
  const middle = mine[1]! as ThreadName;
  agents.add(NAMES[middle]!, "t-nobody");
  await expect.poll(() => heads(t3)).toEqual(mine.filter((name) => name !== middle));
  await t3.rowsRest();
  await pick(t3, "notes", "Move up");
  agents.add(NAMES[middle]!, world().threads[middle]);
  await expect.poll(async () => { const now = await heads(t3); return now.indexOf(middle) > now.indexOf(mine[0]!); }).toBe(true);
});
test("quick moves by the keys all count, and none jumps back", async ({ t3, desk, page }) => {
  const first = (await heads(t3))[0]! as ThreadName;
  await surface(t3, first).focus();
  for (const key of ["ArrowDown", "ArrowDown", "ArrowUp", "ArrowDown", "ArrowUp"]) await page.keyboard.press(`Alt+${key}`);
  await expect.poll(async () => (await heads(t3)).indexOf(first)).toBe(1);
  await expect.poll(() => kept(desk)?.indexOf(NAMES[first]!)).toBe(1);
  await page.waitForTimeout(700);
  expect((await heads(t3)).indexOf(first)).toBe(1);
  expect(kept(desk)?.indexOf(NAMES[first]!)).toBe(1);
  await expect(surface(t3, first)).toBeFocused();
});
test("Customize… opens the figures with that superagent, and the workers' tab for a worker", async ({ t3, page }) => {
  const box = page.frameLocator("[data-mod-settings] iframe").frameLocator("iframe");
  await pick(t3, "beta", "Customize…");
  await expect(box.getByRole("tab", { name: "Figures" })).toHaveAttribute("aria-selected", "true");
  const open = box.locator('.who[aria-expanded="true"]');
  await expect(open).toHaveCount(1);
  await expect(open).toContainText((await t3.row("beta").locator('[data-t3="title"]').innerText()).trim());
  await pick(t3, "alpha1", "Customize…");
  await expect(box.getByRole("tab", { name: "Workers" })).toHaveAttribute("aria-selected", "true");
  await pick(t3, "alpha", "Customize…");
  await expect(open).toContainText((await t3.row("alpha").locator('[data-t3="title"]').innerText()).trim());
});
const LAYOUTS = {
  "as it comes": DEFAULTS.lead,
  "no space in the last line": { top: ["title", "space", "time"], middle: [], bottom: ["state:words", "device:icon", "harness:icon"] },
  "one line, no space": { top: ["title", "time", "device:icon", "harness:icon"], middle: [], bottom: [] },
  "one line with a space": { top: ["title", "space", "time", "device:icon", "harness:icon"], middle: [], bottom: [] },
};
/** From the right edge of a superagent's row, and how high it is. */
const ends = (t3: T3Page, name: ThreadName) => t3.row(name).locator(".lead").evaluate((row) => {
  const edge = row.getBoundingClientRect();
  return { inside: [...row.querySelectorAll('[data-t3="time"], [data-t3="device"], [data-t3="harness"]')].map((part) => `${part.getAttribute("data-t3")} ${Math.round(edge.right - part.getBoundingClientRect().right)}`), height: edge.height };
});
const narrow = (page: T3Page["page"], width: number) => page.evaluate((px) => { for (const one of document.querySelectorAll<HTMLElement>("[style*='--sidebar-width']")) one.style.setProperty("--sidebar-width", `${px}px`); }, width);
for (const [name, lead] of Object.entries(LAYOUTS)) test(`time, device and harness end in one column, with workers or without: ${name}`, async ({ t3, desk, page }) => {
  // Without a space things follow the words, so all have the same words here.
  desk.edit("superagents", "threads.js", (code) => code.replace("  list(threads, view) {", `  list(threads, view) {\n    threads = threads.map((one) => ({ ...one, status: "idle" }));`));
  for (const count of [0, 14]) {
    // The sample has no superagent with so many.
    if (count > 0) desk.edit("superagents", "threads.js", (code) => code.replace("${workers.length}<svg", "14<svg"));
    for (const density of ["compact", "normal", "roomy"]) for (const width of [320, 208]) {
      desk.data("superagents", "rows.json", { logos: true, lead: { ...lead, density }, worker: DEFAULTS.worker });
      await narrow(page, width);
      await expect(page.locator(`.lead.${density}`)).toHaveCount(3);
      if (count > 0) await expect(t3.row("alpha").locator(".fold")).toHaveText("14");
      await t3.rowsRest();
      await expect(async () => {
        const rows = await Promise.all(LEADS.map((one) => ends(t3, one)));
        expect(rows[2]!.inside).toHaveLength(3);
        for (const row of rows) expect(row).toEqual(rows[2]);
      }, `${density}, ${width} wide, ${count || "few"} workers`).toPass({ timeout: 5000 });
    }
  }
  await expect(t3.row("libraries").locator(".fold")).toHaveCount(0);
  await t3.row("alpha").locator(".fold").click();
  await expect(t3.row("alpha1")).toHaveCount(0);
});
test("T3 Code's Done mark is wider than a time; the title gives way, and nothing leaves the row", async ({ t3, desk, page }) => {
  await surface(t3, "beta").click({ position: { x: 18, y: 12 } });
  await expect(t3.row("beta")).not.toContainText("Done");
  await t3.rowsRest();
  await pick(t3, "beta", "Mark unread");
  await expect(t3.row("beta").getByText("Done", { exact: true })).toHaveCount(1);
  try {
    desk.edit("superagents", "threads.js", (code) => code.replace("${workers.length}<svg", "14<svg"));
    for (const lead of [LAYOUTS["as it comes"], LAYOUTS["one line, no space"], LAYOUTS["one line with a space"]]) for (const density of ["compact", "normal", "roomy"]) {
      desk.data("superagents", "rows.json", { logos: true, lead: { ...lead, density }, worker: DEFAULTS.worker });
      await narrow(page, 208);
      await expect(page.locator(`.lead.${density}`)).toHaveCount(3);
      await expect(t3.row("beta").locator(".fold")).toHaveText("14");
      await t3.rowsRest();
      await expect(async () => { expect(await ends(t3, "beta")).toEqual(await ends(t3, "libraries")); }, density).toPass({ timeout: 5000 });
      expect((await t3.row("beta").locator('[data-t3="title"]').boundingBox())!.width).toBeGreaterThan(8);
    }
  } finally {
    // All checks share T3 Code's server. A thread that is open already is looked at only when it opens again.
    await surface(t3, "libraries").click({ position: { x: 18, y: 12 } });
    await expect.poll(() => t3.isOpen("libraries")).toBe(true);
    await surface(t3, "beta").click({ position: { x: 18, y: 12 } });
    await expect(t3.row("beta")).not.toContainText("Done");
  }
});
test("a superagent has no buttons to settle or snooze, but T3 Code's pin", async ({ t3, page }) => {
  await surface(t3, "alpha").hover({ position: { x: 50, y: 8 } });
  await expect(t3.row("alpha").getByRole("button", { name: /settle|snooze/i })).toHaveCount(0);
  await expect(t3.row("alpha").getByRole("button", { name: "Unpin thread" })).toHaveCount(0);
  await pick(t3, "alpha", "Pin");
  try {
    await expect(t3.row("alpha").getByRole("button", { name: "Unpin thread" })).toBeVisible();
    await page.mouse.move(700, 400);
    // Its time ends where the others' do.
    await expect(async () => { expect(await ends(t3, "alpha")).toEqual(await ends(t3, "libraries")); }).toPass({ timeout: 5000 });
  }
  finally { await t3.rowsRest(); await pick(t3, "alpha", "Unpin"); }
  await expect(t3.row("alpha").getByRole("button", { name: "Unpin thread" })).toHaveCount(0);
});
test("under the mouse the time gives way to T3 Code's buttons, and no row grows or sticks out", async ({ t3, page }) => {
  for (const width of [260, 210]) {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.evaluate((px) => { for (const one of document.querySelectorAll<HTMLElement>("[style*='--sidebar-width']")) one.style.setProperty("--sidebar-width", `${px}px`); }, width);
    await t3.rowsRest();
    for (const name of ["alpha1", "alpha2"] as const) {
      await page.mouse.move(900, 300);
      await surface(t3, name).evaluate((one) => one.scrollIntoView({ block: "center" }));
      const before = await surface(t3, name).boundingBox(), settle = t3.row(name).getByRole("button", { name: "Settle thread" });
      await surface(t3, name).hover({ position: { x: 50, y: 8 } });
      await settle.click({ trial: true });
      expect(await surface(t3, name).boundingBox()).toEqual(before);
      const button = (await settle.boundingBox())!;
      expect(button.x + button.width).toBeLessThanOrEqual(before!.x + before!.width);
      await expect(t3.row(name).locator('[data-t3="title"]')).toBeVisible();
    }
  }
});
