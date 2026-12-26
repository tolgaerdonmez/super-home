// The decision page in a browser of its own, on a copied inbox: pictures shown large, with the mouse, the keys and fingers.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test as base } from "../.forge/tests/support/desk.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OUT = path.join(HOME, "tmp/t3-plugins/look/window");
const svg = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="${color}"/><circle cx="300" cy="260" r="120" fill="white"/></svg>`;
const test = base.extend<{ url: string }>({
  url: async ({ browser }, use) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "screen-look-")), write = (file: string, text: string | Buffer) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
    // The page shows no SVG, so the browser makes the pictures.
    const painter = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    for (const [name, color] of [["one", "steelblue"], ["two", "coral"], ["three", "seagreen"]] as const) { await painter.setContent(`<body style="margin:0">${svg(color)}`); write(`${name}.png`, await painter.screenshot()); }
    await painter.close();
    write("agents/main/role.md", "x"); write("agents/main/threads.json", "{}");
    write("agents/main/decisions/look.json", JSON.stringify({ id: "look", agent: "main", task: "job", question: "Which one?", why: "Because.", images: ["three.png"], options: [{ id: "a", label: "Blue", image: "one.png" }, { id: "b", label: "Coral", image: "two.png" }], recommended: "a", asked: "2030-01-01" }));
    const page: ChildProcess = spawn("bun", [path.join(import.meta.dirname, "page.ts"), root], { stdio: ["pipe", "pipe", "inherit"] });
    const port = await new Promise<string>((resolve) => page.stdout!.once("data", (chunk) => resolve(String(chunk).trim())));
    await use(`http://127.0.0.1:${port}/`);
    page.kill(); fs.rmSync(root, { recursive: true });
  },
});
const large = (page: Page) => page.locator("dialog.large"), scale = (page: Page) => large(page).locator(".stage img").evaluate((image) => image.getBoundingClientRect().width / (image as HTMLElement).offsetWidth);
const nothingChosen = (page: Page) => expect(page.locator('.option[aria-pressed="true"]')).toHaveCount(0);

test("with the mouse and the keys", async ({ page, url }) => {
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message)); page.on("console", (message) => { if (message.type() === "error") wrong.push(message.text()); });
  await page.goto(url);
  await page.locator(".option img").nth(1).click();
  await expect(large(page).locator(".name")).toHaveText("Coral · 3/3");
  await page.keyboard.press("ArrowLeft");
  await expect(large(page).locator(".name")).toHaveText("Blue · 2/3");
  await page.getByRole("button", { name: "Sonraki resim" }).click();
  await expect(large(page).locator(".name")).toHaveText("Coral · 3/3");
  await page.keyboard.press("+");
  expect(await scale(page)).toBeCloseTo(1.5, 1);
  await page.keyboard.press("0");
  await large(page).locator(".stage img").dblclick();
  expect(await scale(page)).toBeCloseTo(2.5, 1);
  await page.keyboard.press("Escape");
  await expect(large(page)).toHaveCount(0);
  await expect(page).toHaveURL(url);
  // Closed by Escape it leaves nothing behind that "back" would have to step over.
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await page.locator(".images img").click();
  await page.mouse.click(20, 400);
  await expect(large(page)).toHaveCount(0);
  await nothingChosen(page);
  await page.locator(".option", { hasText: "Coral" }).getByText("Coral").click();
  await expect(page.locator('.option[aria-pressed="true"]')).toHaveCount(1);
  expect(wrong).toEqual([]);
});
test("Kapat closes the card after confirmation without sending an answer", async ({ page, url }) => {
  const wrong: string[] = [];
  page.on("pageerror", (error) => wrong.push(error.message));
  await page.goto(url);
  const toggle = page.locator(".close-toggle"), confirm = page.locator(".close-confirm");
  await toggle.click();
  await expect(confirm).toContainText("Agent'a bir şey gönderilmez; kart kapanır.");
  await expect(confirm.getByRole("button", { name: "Vazgeç", exact: true })).toBeFocused();
  await confirm.getByRole("button", { name: "Vazgeç", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(async () => (await (await fetch("/api/state")).json()).decisions.length)).toBe(1);
  await toggle.click();
  await confirm.locator("input").fill("eski kaldı");
  await confirm.getByRole("button", { name: "Kapat", exact: true }).click();
  await expect(page.locator(".card")).toHaveCount(0);
  await expect(page.getByText("Bekleyen karar yok.")).toBeVisible();
  const state = await page.evaluate(async () => (await (await fetch("/api/state")).json()) as { decisions: unknown[]; answered: object; left: object });
  expect([state.decisions.length, Object.keys(state.answered), Object.keys(state.left)]).toEqual([0, [], []]);
  expect(wrong).toEqual([]);
});
test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  test("with fingers: swipe, pinch, tap outside, and the back gesture", async ({ page, url }) => {
    await page.goto(url);
    await page.locator(".option img").first().tap();
    const name = large(page).locator(".name"), client = await page.context().newCDPSession(page);
    const touch = (type: string, ...points: [number, number][]) => client.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    await expect(name).toHaveText("Blue · 2/3");
    const picture = (await large(page).locator(".stage img").boundingBox())!;
    expect(picture.width).toBeGreaterThan(380);
    await page.screenshot({ path: path.join(OUT, "screen-phone-large.png") });
    await touch("touchStart", [300, 420]); await touch("touchMove", [200, 425]); await touch("touchMove", [120, 428]); await touch("touchEnd");
    await expect(name).toHaveText("Coral · 3/3");
    await touch("touchStart", [170, 420], [220, 420]); await touch("touchMove", [120, 420], [270, 420]); await touch("touchMove", [70, 420], [320, 420]); await touch("touchEnd");
    expect(await scale(page)).toBeGreaterThan(3);
    // Zoomed in, a finger moves the picture and doesn't leave it.
    await touch("touchStart", [300, 420]); await touch("touchMove", [180, 420]); await touch("touchEnd");
    await expect(name).toHaveText("Coral · 3/3");
    await page.goBack();
    await expect(large(page)).toHaveCount(0);
    await expect(page.getByText("Which one?")).toBeVisible();
    await page.locator(".option img").first().tap();
    await page.touchscreen.tap(195, 780);
    await expect(large(page)).toHaveCount(0);
    await nothingChosen(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
