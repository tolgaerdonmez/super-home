/** Superagents' ⌘1..9 jump straight to their heads, in the order the list shows them. */
import fs from "node:fs";
import path from "node:path";
import { type Desk, expect, type T3Page, test as base, world } from "../.forge/tests/support/desk.ts";
import type { ThreadName } from "../.forge/tests/support/t3.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), MOD = path.join(HOME, "orchestrators/t3/mods/superagents");
const HEADS: ThreadName[] = ["alpha", "beta", "libraries", "notes"];
interface Agents { add(name: string, lead: string, workers?: string[]): void }
const test = base.extend<{ agents: Agents }>({
  mods: [["inbox"], { option: true }],
  thread: "login",
  agents: [async ({ desk }, use) => {
    const root = path.join(desk.home, "home-copy"), { threads } = world();
    const add = (name: string, lead: string, workers: string[] = []) => {
      const folder = path.join(root, "agents", name);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "threads.json"), JSON.stringify({ active: { id: `t3:${lead}` }, workers: Object.fromEntries(workers.map((id) => [id, {}])) }));
    };
    add("main", threads.alpha, [threads.alpha1, threads.alpha2]);
    add("side-projects", threads.beta, [threads.beta1]);
    add("jobhunt", threads.libraries);
    add("tum-assistant", threads.notes);
    desk.data("superagents", "settings.json", { home: root });
    fs.cpSync(MOD, path.join(desk.own, "superagents"), { recursive: true });
    await use({ add });
  }, { auto: true }],
});

const modifierOf = (page: T3Page["page"]) => page.evaluate(() => (/Mac/i.test(navigator.platform) ? "Meta" : "Control"));
const drawn = (t3: T3Page) => t3.page.locator("li[data-mod-row]");
/** The heads in the order the sidebar draws them. */
async function orderedHeads(t3: T3Page): Promise<ThreadName[]> {
  const { threads } = world();
  const order = await t3.order();
  return order.filter((name): name is ThreadName => HEADS.includes(name as ThreadName));
}

test.beforeEach(async ({ t3 }) => { await expect(drawn(t3)).toHaveCount(7); await t3.rowsRest(); });

test("⌘1..4 open each superagent head in the drawn order, skipping workers and drafts; hints agree", async ({ t3, page }) => {
  const heads = await orderedHeads(t3);
  expect(heads).toHaveLength(4);
  const rows = await t3.order();
  // Row 2 is the first head's worker; jumping 2 goes to the second head, not that worker.
  expect(rows[0]).toBe(heads[0]);
  expect(HEADS).not.toContain(rows[1]);
  for (const [index, head] of heads.entries()) {
    await t3.open("login");
    await expect(drawn(t3)).toHaveCount(7);
    await t3.rowsRest();
    await page.keyboard.press(`ControlOrMeta+Digit${index + 1}`);
    await expect.poll(() => t3.isOpen(head)).toBe(true);
  }
  // Holding the modifier labels only the heads, with their own number; workers and other rows none.
  await t3.open("login");
  await expect(drawn(t3)).toHaveCount(7);
  await t3.rowsRest();
  const mod = await modifierOf(page);
  await page.keyboard.down(mod);
  await page.waitForTimeout(350);
  const badges = await t3.page.locator("li[data-thread-item]").evaluateAll((items) => items.flatMap((item) => [...item.querySelectorAll("[data-jump-hint]")].map((hint) => ({ id: (item as HTMLElement).dataset.threadItem!, label: hint.textContent }))));
  await page.keyboard.up(mod);
  const { environmentId, threads } = world();
  const labelOf = (name: ThreadName) => badges.find((badge) => badge.id === `${environmentId}:${threads[name]}`)?.label ?? null;
  for (const [index, head] of heads.entries()) expect(labelOf(head)).toMatch(new RegExp(`${index + 1}$`));
  for (const name of ["alpha1", "alpha2", "beta1", "card"] as const) expect(labelOf(name)).toBeNull();
  // More numbers than heads keep T3 Code's own row: the fifth row.
  const fifth = (await t3.order())[4] as ThreadName;
  await page.keyboard.press("ControlOrMeta+Digit5");
  await expect.poll(() => t3.isOpen(fifth)).toBe(true);
});

test("a draft above the superagents is skipped and unlabelled; a jump closes a mod's page", async ({ t3, page }) => {
  const heads = await orderedHeads(t3);
  await t3.rowsRest();
  await page.getByRole("button", { name: /^New thread/ }).first().click();
  await expect(page).toHaveURL(/\/draft\//);
  await t3.writingBox().click();
  await page.keyboard.type("a draft");
  await t3.rowsRest();
  await t3.row("login").locator("[data-sidebar-row]").click();
  await expect.poll(() => t3.isOpen("login")).toBe(true);
  const draft = page.getByTestId("sidebar-draft-row");
  await expect(draft).toBeVisible();
  const mod = await modifierOf(page);
  await page.keyboard.down(mod);
  await page.waitForTimeout(350);
  await expect(draft.locator("[data-jump-hint]")).toHaveCount(0);
  await expect(t3.row(heads[0]!).locator("[data-jump-hint]")).toHaveText(/1$/);
  await page.keyboard.up(mod);
  // A mod's page gives way to the jumped thread.
  await t3.entry("inbox").click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator("[data-mod-page=inbox]")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Digit1");
  await expect.poll(() => t3.isOpen(heads[0]!)).toBe(true);
  await expect(page.locator("[data-mod-page=inbox]")).toHaveCount(0);
});
