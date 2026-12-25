// On a touch screen: 44 pixels for a finger, 16 for what is typed. On a computer nothing changes.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { expect } from "../.forge/tests/support/desk.ts";
import { FOUR, HOME, OWN, phone as onPhone, SIDEWAYS, test as base } from "./yard.ts";

const OUT = path.join(HOME, "tmp/t3-plugins/look/yard"), isWebkit = process.env.CHECK_PHONE === "webkit";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `${name}${isWebkit ? "-webkit" : ""}.png`) });
const test = base.extend<{ decisions: void }>({
  decisions: [async ({ desk, crew }, use) => {
    const page: ChildProcess = spawn("bun", [path.join(import.meta.dirname, "page.ts"), crew.root], { stdio: ["pipe", "pipe", "inherit"] });
    const url = `http://127.0.0.1:${await new Promise<string>((resolve, reject) => { page.stdout!.once("data", (chunk) => resolve(String(chunk).trim())); page.once("exit", () => reject(new Error("The page stopped"))); })}`;
    desk.data("decisions", "settings.json", { home: crew.root, page: url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use();
    if (page.exitCode === null) await new Promise((done) => { page.once("exit", done); page.kill(); });
  }, { auto: true }],
});
test.use(onPhone);
test.use({ agents: { ...FOUR, main: { ...FOUR.main!, status: "idle" } } });

/** What can be pressed in there and how large that is for a finger, with the room around it that belongs to it. */
const small = (box: Locator, least = 44) => box.evaluate((root, least) => {
  const out: string[] = [], inside = (node: Element): Element[] => [node, ...[...(node.shadowRoot?.children ?? []), ...node.children].flatMap(inside)];
  for (const one of inside(root)) {
    if (!one.matches("button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button]") || !(one as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const { width, height } = one.getBoundingClientRect();
    if (width === 0 || height === 0) continue;
    const more = getComputedStyle(one, "::after"), isMore = more.content !== "none" && more.position === "absolute", at = [Math.max(width, isMore ? parseFloat(more.width) || 0 : 0), Math.max(height, isMore ? parseFloat(more.height) || 0 : 0)];
    if (at[0]! < least - .5 || at[1]! < least - .5) out.push(`${(one.getAttribute("aria-label") ?? one.textContent ?? one.tagName).trim().slice(0, 40)}: ${at.map(Math.round).join(" × ")}`);
    if (one.matches("input:not([type=checkbox], [type=radio]), textarea, select") && parseFloat(getComputedStyle(one).fontSize) < 16) out.push(`${one.getAttribute("aria-label") ?? one.tagName}: text of ${getComputedStyle(one).fontSize}`);
  }
  return out;
}, least);

test("the drawer's rows", async ({ phone, page }) => {
  await page.goto(phone.t3.address("card"));
  await page.getByRole("button", { name: /sidebar/i }).first().tap();
  const rows = page.locator("li[data-mod-row]");
  await expect(rows).toHaveCount(9);
  await phone.t3.rowsRest();
  await shot(page, "touch-drawer");
  const heights = await rows.evaluateAll((all) => all.map((one) => Math.round(one.querySelector("[data-sidebar-row]")!.getBoundingClientRect().height)));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  for (const row of await rows.all()) await expect.poll(() => small(row.locator("[data-mod-markup]"))).toEqual([]);
});
/** Where a press really meets it, within its 44 pixels: what lies over it or cuts it off doesn't count. `map` shows one sign for 4 pixels. */
const met = (it: Locator) => it.evaluate((one) => {
  const box = one.getBoundingClientRect(), more = getComputedStyle(one, "::after"), isMore = more.content !== "none" && more.position === "absolute";
  const left = box.left + (isMore ? parseFloat(more.left) : 0), top = box.top + (isMore ? parseFloat(more.top) : 0), width = isMore ? parseFloat(more.width) : box.width, height = isMore ? parseFloat(more.height) : box.height;
  const own = (x: number, y: number) => { let hit = document.elementFromPoint(x, y); while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y); return hit !== null && one.contains(hit); };
  let all = 0; const map: string[] = [];
  for (let y = 2; y < height; y += 4) { let line = ""; for (let x = 2; x < width; x += 4) { const is = own(left + x, top + y); if (is) all++; line += is ? "#" : "."; } map.push(line); }
  const row = one.closest("[data-mod-markup]") ?? (one.getRootNode() as ShadowRoot).host, around = row.getBoundingClientRect();
  return { at: [left, top, width, height].map(Math.round), row: [around.left, around.top, around.width, around.height].map(Math.round), share: all / (Math.ceil((width - 2) / 4) * Math.ceil((height - 2) / 4)), map };
});
test.describe.configure({ mode: "default" });
/** Pinned by its menu, unless a check that ended early left it so. */
const pinned = async (row: Locator, page: Page) => {
  if (await row.getByRole("button", { name: "Unpin thread" }).count() > 0) return;
  await row.locator("[data-sidebar-row]").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^pin/i }).first().click();
};
for (const [name, kind] of [["alpha", "superagent"], ["alpha2", "worker"]] as const) test(`a pinned ${kind}: its pin has a finger's size and takes no other press`, async ({ phone, page }) => {
  await page.goto(phone.t3.address("card"));
  await page.getByRole("button", { name: /sidebar/i }).first().tap();
  await phone.t3.rowsRest();
  const row = phone.t3.row(name), pin = row.getByRole("button", { name: "Unpin thread" }), fold = row.locator(".fold");
  // By itself, or it would only be seen when another check left one pinned.
  await pinned(row, page);
  await expect(pin).toBeVisible();
  await phone.t3.rowsRest();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, `touch-pinned-${kind}`);
  expect(await small(row.locator("[data-mod-markup]"))).toEqual([]);
  const seen = await row.locator(".tack").evaluate((one) => { const { width, height } = one.getBoundingClientRect(); return [width, height]; });
  expect(seen).toEqual([12, 12]);
  expect(await row.locator(".pen").evaluate((one) => one.getBoundingClientRect().width)).toBe(0);
  const room = await met(pin);
  console.log(kind, JSON.stringify(room.at), JSON.stringify(room.row), room.share.toFixed(2), "\n" + room.map.join("\n"));
  // A superagent's badge stands 24 pixels below the pin, so the room is divided: above the badge all is the pin's, on it all is the badge's.
  const badge = kind === "superagent" ? await met(fold) : null, box44 = (await fold.count()) > 0 ? await fold.boundingBox() : null;
  if (badge) console.log("badge", JSON.stringify(badge.at), badge.share.toFixed(2), "\n" + badge.map.join("\n"));
  const above = box44 ? room.map.filter((_, n) => room.at[1]! + n * 4 + 4 <= box44.y) : room.map;
  expect(above.length * 4).toBeGreaterThanOrEqual(badge ? 28 : 44);
  expect(above.join("")).toMatch(/^#+$/);
  if (badge && box44) { const on = badge.map.filter((_, n) => { const y = badge.at[1]! + n * 4 + 2; return y > box44.y && y < box44.y + box44.height; }); expect(on.join("")).toMatch(/^#+$/); }
  if (kind === "superagent") {
    const at = (await fold.boundingBox())!;
    await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await fold.tap();
    await expect(fold).toHaveAttribute("aria-expanded", "true");
    await phone.t3.rowsRest();
  }
  // The far end of its room, over the time: unpinned, and no chat opened.
  const box = (await pin.boundingBox())!, address = page.url();
  await page.touchscreen.tap(box.x + box.width - 3, box.y + 10);
  await expect(pin).toHaveCount(0);
  expect(page.url()).toBe(address);
});
test("a pinned superagent with an unsent draft shows its pen, too", async ({ phone, page }) => {
  await page.goto(phone.t3.address("alpha"));
  // Written on a wide screen: here only the row counts, and on a phone the writing box is folded.
  const phoneSize = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("[data-chat-composer-form] [contenteditable=true]").filter({ visible: true }).first().click();
  await page.keyboard.type("Not sent yet");
  await page.waitForTimeout(600);
  await page.setViewportSize(phoneSize);
  await page.goto(phone.t3.address("card"));
  await page.getByRole("button", { name: /sidebar/i }).first().tap();
  await phone.t3.rowsRest();
  const row = phone.t3.row("alpha"), pin = row.getByRole("button", { name: "Unpin thread" });
  await pinned(row, page);
  await expect(pin).toBeVisible();
  await phone.t3.rowsRest();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, "touch-pinned-draft");
  expect(await row.locator(".pen").evaluate((one) => one.getBoundingClientRect().width)).toBe(12);
  expect(await small(row.locator("[data-mod-markup]"))).toEqual([]);
  await pin.tap({ position: { x: 2, y: 2 } });
  await expect(pin).toHaveCount(0);
});
test("the line above the writing box, and what unfolds from it", async ({ phone, page }) => {
  await page.goto(phone.t3.address("alpha"));
  const line = page.locator("[data-mod-line=decisions]"), banner = page.locator("[data-slot=composer-banner]", { has: line });
  await expect(line).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, "touch-line");
  expect(await small(banner)).toEqual([]);
  await line.tap();
  const frame = phone.t3.frame("unfolded", "decisions");
  await expect(frame.locator("button").first()).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, "touch-unfolded");
  expect(await small(frame.locator("body"))).toEqual([]);
  await frame.locator("li button").first().tap();
  await page.waitForTimeout(400);
  await shot(page, "touch-question");
  expect(await small(frame.locator("body"))).toEqual([]);
});
test("the Decisions page", async ({ phone, page }) => {
  await page.goto(phone.t3.address("card"));
  await page.getByRole("button", { name: /sidebar/i }).first().tap();
  await phone.t3.entry("decisions").tap();
  const frame: FrameLocator = phone.t3.frame("page", "decisions");
  await expect(frame.locator(".ask").first()).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "touch-decisions");
  const closed = await small(frame.locator("body"));
  await frame.locator(".ask").first().tap();
  await page.waitForTimeout(400);
  await shot(page, "touch-card");
  expect([closed, await small(frame.locator("body"))]).toEqual([[], []]);
  // On its side T3 Code counts the phone as a wide window; a field below 16 pixels would still make it zoom in.
  await page.setViewportSize(SIDEWAYS);
  await page.waitForTimeout(300);
  await shot(page, "touch-side");
  expect(await small(frame.locator("body"))).toEqual([]);
});
