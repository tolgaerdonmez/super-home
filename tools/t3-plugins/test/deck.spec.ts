// On a phone: one superagent's decisions as a pile of cards. What a finger does, and what of it reaches the inbox.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { FrameLocator, Locator, Page } from "@playwright/test";
import { bodyRoot, drawnFrame } from "./place.ts";
import { expect } from "../.forge/tests/support/desk.ts";
import { FOUR, HOME, OWN, phone as onPhone, SIDEWAYS, test as base } from "./yard.ts";

const OUT = path.join(HOME, "tmp/t3-plugins/look/yard"), isWebkit = process.env.CHECK_PHONE === "webkit";
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `${name}${isWebkit ? "-webkit" : ""}.png`) });
/** What a finger to the right does in the version under check. */
const RIGHT = /right: "(\w+)"/.exec(fs.readFileSync(path.join(OWN, "decisions/inbox.html"), "utf8"))![1];
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** One of each kind, in the order they were asked. */
const CARDS = {
  colour: { question: "Blue or green for the buttons on the start page?", why: "Both can be read well, light and dark. Green is closer to the logo.", options: [{ id: "blue", label: "Blue", image: "one.png" }, { id: "green", label: "Green", detail: "closer to the logo", image: "one.png" }], recommended: "green" },
  login: { question: "Sign in to the mail account once more", why: "The session ran out this morning.", step: true, options: [{ id: "done", label: "Done" }, { id: "wont", label: "Won't do it" }], recommended: null },
  small: { question: "Do these small choices fit?", why: "All are built and easy to change.", options: [], recommended: null, review: [{ id: "corner", question: "Corners?", recommended: "round", options: [{ id: "round", label: "Round" }, { id: "square", label: "Square" }] }, { id: "font", question: "Letters?", recommended: "large", options: [{ id: "large", label: "Large" }, { id: "small", label: "Small" }] }] },
  name: { question: "What should the new page be called?", why: "Only you know.", options: [], recommended: null },
} as const;
type Name = keyof typeof CARDS;
const test = base.extend<{ inbox: { read: (id: Name) => { answer?: { option: string | null; words?: string; picks?: Record<string, string> }; later?: { until: string }; thread?: unknown[] }; write: (id: string, card: object) => void; stop: () => void } }>({
  inbox: [async ({ desk, crew }, use) => {
    const folder = path.join(crew.root, "agents/main/decisions");
    fs.writeFileSync(path.join(crew.root, "one.png"), PICTURE);
    const write = (id: string, card: object) => fs.writeFileSync(path.join(folder, `${id}.json`), JSON.stringify({ id, agent: "main", task: "look", asked: "2030-01-01", ...card }));
    Object.entries(CARDS).forEach(([id, card], n) => write(id, { ...card, at: `2030-01-01T10:0${n}:00.000Z` }));
    const page: ChildProcess = spawn("bun", [path.join(import.meta.dirname, "page.ts"), crew.root], { stdio: ["pipe", "pipe", "inherit"] });
    const url = `http://127.0.0.1:${await new Promise<string>((resolve, reject) => { page.stdout!.once("data", (chunk) => resolve(String(chunk).trim())); page.once("exit", () => reject(new Error("The page stopped"))); })}`;
    desk.data("decisions", "settings.json", { home: crew.root, page: url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use({ read: (id) => JSON.parse(fs.readFileSync(path.join(folder, `${id}.json`), "utf8")), write, stop: () => void page.kill() });
    if (page.exitCode === null && page.signalCode === null) await new Promise((done) => { page.once("exit", done); page.kill(); });
  }, { auto: true }],
});
test.use(onPhone);
test.use({ agents: { ...FOUR, main: { ...FOUR.main!, status: "idle", decisions: [] } } });

const parts = (deck: Locator | FrameLocator) => ({ card: deck.locator(".top-card"), send: deck.locator(".send-it"), skip: deck.locator("#deck .skip"), said: deck.locator("#deck .said"), left: deck.locator("#deck > header small"), question: deck.locator(".top-card h3") });
/** From the superagents' page, as he gets there. */
const deal = async (phone: { open: () => Promise<void>; t3: any }) => {
  await phone.open();
  const yard = phone.t3.frame("page", "superagents");
  await yard.locator('[data-of="main"]').tap();
  await yard.locator("#sheet").getByRole("button", { name: CARDS.colour.question }).tap();
  const deck = drawnFrame(phone.t3, "page", "decisions");
  await expect(deck.locator(".top-card h3")).toBeVisible();
  return deck;
};
/** Chromium keeps the way back from a page inside another one; there it only closes. Every browser on an iPhone is WebKit. */
const left = async (phone: { t3: { frame: (place: "page", mod: string) => FrameLocator } }, page: Page) => {
  await expect(page.locator("[data-mod-page=decisions]")).toHaveCount(0);
  if (!isWebkit) return;
  await page.waitForTimeout(700);
  await expect(phone.t3.frame("page", "superagents").locator('[data-of="main"]')).toBeVisible();
};
/** A finger, with all that Chromium does about it; WebKit has no such thing for checks, so there the page gets the events. */
async function swipe(page: Page, deck: Locator | FrameLocator, by: number, { down = 0, back = 0, slow = true, hold = false } = {}) {
  const box = (await deck.locator(".pile").boundingBox())!, x = box.x + (by > 0 ? 60 : box.width - 60), y = box.y + box.height * .6, steps = slow ? 14 : 4;
  const way = [...Array.from({ length: steps }, (_, n) => [x + by * (n + 1) / steps, y + down * (n + 1) / steps]), ...(back ? Array.from({ length: 8 }, (_, n) => [x + by - back * (n + 1) / 8, y + down]) : []), ...(slow ? [[x + by - back, y + down], [x + by - back, y + down]] : [])] as [number, number][];
  if (isWebkit) {
    const send = (type: string, at: [number, number]) => deck.locator(".pile").evaluate((pile, [type, x, y]) => { const { left, top } = (window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 }); (type === "pointerdown" ? document.elementFromPoint(x - left, y - top) ?? pile : pile).dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 7, pointerType: "touch", clientX: x, clientY: y })); }, [type, ...at] as [string, number, number]);
    const zero = await bodyRoot(deck).evaluate(() => 0), frame = (await bodyRoot(deck).boundingBox())!;
    void zero;
    const inside = ([a, b]: [number, number]): [number, number] => [a - frame.x, b - frame.y];
    await send("pointerdown", inside([x, y]));
    for (const at of way) { await send("pointermove", inside(at)); await page.waitForTimeout(slow ? 25 : 8); }
    if (!hold) await send("pointerup", inside(way.at(-1)!));
    return async () => send("pointerup", inside(way.at(-1)!));
  }
  const cdp = await page.context().newCDPSession(page), touch = (type: string, at?: [number, number]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] } as never);
  await touch("touchStart", [x, y]);
  for (const at of way) { await touch("touchMove", at); await page.waitForTimeout(slow ? 25 : 8); }
  if (!hold) await touch("touchEnd");
  return async () => { await touch("touchEnd"); };
}

test("the pressed one lies on top; skipping sends nothing and can be taken back", async ({ phone, page, inbox }) => {
  const deck = await deal(phone), { question, left, said, skip } = parts(deck);
  await expect(question).toHaveText(CARDS.colour.question);
  await expect(left).toHaveText("4 decisions waiting");
  await page.waitForTimeout(300);
  await shot(page, "deck");
  await (await swipe(page, deck, -170));
  await expect(question).toHaveText(CARDS.login.question);
  await expect(said).toContainText("Skipped, nothing was sent.");
  await deck.getByRole("button", { name: "Undo" }).tap();
  await expect(question).toHaveText(CARDS.colour.question);
  // All skipped: they wait on, and he can look at them again.
  for (let n = 0; n < 4; n++) { await skip.tap(); await page.waitForTimeout(350); }
  await expect(deck.getByText("4 skipped, still waiting")).toBeVisible();
  await shot(page, "deck-skipped");
  await deck.getByRole("button", { name: "Look at the 4 again" }).tap();
  await expect(question).toHaveText(CARDS.colour.question);
  for (const id of Object.keys(CARDS) as Name[]) expect(inbox.read(id).answer).toBeUndefined();
});
test("a finger that changes its mind, goes a little way, flicks, or goes up and down sends nothing", async ({ phone, page, inbox }) => {
  const deck = await deal(phone), { question, card } = parts(deck);
  for (const [by, how] of [[90, {}], [120, { slow: false }], [230, { back: 160 }], [20, { down: -160 }], [-50, {}]] as const) {
    await swipe(page, deck, by, how);
    await page.waitForTimeout(450);
    await expect(question).toHaveText(CARDS.colour.question);
    expect(await card.evaluate((one) => one.style.transform)).toBe("");
  }
  await page.waitForTimeout(500);
  expect(inbox.read("colour").answer).toBeUndefined();
});
test("to the right it does what was chosen, the recommended one goes out and says when, and Undo brings the card back", async ({ phone, page, inbox }) => {
  const deck = await deal(phone), { question, said, left, send } = parts(deck);
  await expect(send).toHaveText("Send the recommendedGreen");
  if (RIGHT === "send") {
    const lift = await swipe(page, deck, 215, { hold: true });
    await expect(deck.locator(".stamp.right.far")).toHaveText("Green");
    await shot(page, "deck-right");
    await lift();
  } else {
    // Here a finger never sends: nothing lies before the first card, and later it only brings back what was skipped.
    await swipe(page, deck, 215);
    await page.waitForTimeout(400);
    await expect(question).toHaveText(CARDS.colour.question);
    await swipe(page, deck, -170);
    await expect(question).toHaveText(CARDS.login.question);
    await swipe(page, deck, 215);
    await expect(question).toHaveText(CARDS.colour.question);
    expect(inbox.read("colour").answer).toBeUndefined();
    await send.tap();
    await expect(question).toHaveText(CARDS.login.question);
    await swipe(page, deck, 215);
    await page.waitForTimeout(400);
    expect(inbox.read("colour").answer).toMatchObject({ option: "green" });
  }
  await expect(question).toHaveText(CARDS.login.question);
  await expect(said).toContainText("Green");
  await expect(left).toHaveText("3 decisions waiting");
  // As on the decision page: how long it can be taken back before anybody hears of it.
  await expect(said).toContainText(/goes out in \d+ (seconds|minutes)/);
  await shot(page, "deck-sent");
  expect(inbox.read("colour").answer).toMatchObject({ option: "green" });
  await deck.getByRole("button", { name: "Undo" }).tap();
  await expect(question).toHaveText(CARDS.colour.question);
  await expect.poll(() => inbox.read("colour").answer ?? null).toBeNull();
  await expect(left).toHaveText("4 decisions waiting");
});
test("every kind of card can be answered: another option with a note, a step, several choices, own words, a day", async ({ phone, page, inbox }) => {
  const deck = await deal(phone), { question, card, send, said } = parts(deck);
  await card.getByRole("button", { name: /^Blue/ }).tap();
  await expect(send).toHaveText("SendBlue");
  await card.locator(".words").fill("But a dark one");
  await send.tap();
  await expect(question).toHaveText(CARDS.login.question);
  expect(inbox.read("colour").answer).toMatchObject({ option: "blue", words: "But a dark one" });
  // Nothing is recommended for a step: neither the button nor the finger sends anything by itself.
  await expect(send).toBeDisabled();
  await swipe(page, deck, 250);
  await page.waitForTimeout(400);
  await expect(question).toHaveText(CARDS.login.question);
  await shot(page, "deck-step");
  await card.getByRole("button", { name: /^Done/ }).tap();
  await send.tap();
  await expect(question).toHaveText(CARDS.small.question);
  expect(inbox.read("login").answer).toMatchObject({ option: "done" });
  await card.getByRole("button", { name: "Square", exact: true }).tap();
  await expect(send).toHaveText("Send with 1 change");
  await shot(page, "deck-small");
  await send.tap();
  await expect(question).toHaveText(CARDS.name.question);
  expect(inbox.read("small").answer).toMatchObject({ picks: { corner: "square" } });
  // Put off on the card itself, and taken back.
  await card.getByRole("button", { name: "Postpone" }).tap();
  await card.getByRole("button", { name: /^Tomorrow/ }).tap();
  await expect(deck.getByText("All done")).toBeVisible();
  await expect(said).toContainText("Postponed");
  await shot(page, "deck-done");
  await deck.getByRole("button", { name: "Undo" }).tap();
  await expect(question).toHaveText(CARDS.name.question);
  await expect(send).toBeDisabled();
  await card.locator(".words").fill("Garden");
  await expect(send).toContainText("Your own answer");
  await send.tap();
  await expect(deck.getByText("All done")).toBeVisible();
  expect(inbox.read("name").answer).toMatchObject({ words: "Garden" });
  await deck.locator(".end").getByRole("button", { name: "Back" }).tap();
  await left(phone, page);
});
test("one that comes, one settled elsewhere, the list, turning the phone, and what a finger can press", async ({ phone, page, inbox, crew }) => {
  const deck = await deal(phone), { question, left, said } = parts(deck);
  inbox.write("late", { question: "One more, just now?", why: "It came while you looked.", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes", at: "2030-01-01T11:00:00.000Z" });
  await expect(left).toHaveText("5 decisions waiting");
  await expect(question).toHaveText(CARDS.colour.question);
  const small = () => deck.locator("#deck").evaluate((box) => [...box.querySelectorAll("button")].filter((one) => one.checkVisibility() && !one.closest("[inert]") && !one.matches(".link") && (one.getBoundingClientRect().height < 43.5 || one.getBoundingClientRect().width < 43.5)).map((one) => `${one.className} ${one.textContent} ${Math.round(one.getBoundingClientRect().width)}×${Math.round(one.getBoundingClientRect().height)}`));
  expect(await small()).toEqual([]);
  fs.rmSync(path.join(crew.root, "agents/main/decisions/colour.json"));
  await expect(question).toHaveText(CARDS.login.question);
  await expect(said).toContainText("This decision is no longer waiting.");
  await page.setViewportSize(SIDEWAYS);
  await page.waitForTimeout(300);
  await shot(page, "deck-sideways");
  await expect(parts(deck).skip).toBeInViewport({ ratio: 1 });
  await expect(parts(deck).send).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(onPhone.viewport);
  await deck.getByRole("button", { name: "Show as a list" }).tap();
  await expect(deck.locator(".inbox > li")).toHaveCount(4);
  await deck.getByRole("button", { name: "One by one" }).tap();
  await expect(question).toHaveText(CARDS.login.question);
});
test("what can't be sent comes back and says why, with what was chosen", async ({ phone, page, inbox }) => {
  const deck = await deal(phone), { question, card, send, left } = parts(deck);
  await card.getByRole("button", { name: /^Blue/ }).tap();
  inbox.stop();
  if (RIGHT === "send") await swipe(page, deck, 215); else await send.tap();
  await expect(card.locator(".notice.problem")).toContainText("Not saved");
  await expect(question).toHaveText(CARDS.colour.question);
  await expect(send).toHaveText("SendBlue");
  await expect(send).toBeEnabled();
  await expect(left).toHaveText("4 decisions waiting");
  await expect.poll(() => card.evaluate((one) => one.style.transform)).toBe("");
  await shot(page, "deck-lost");
  expect(inbox.read("colour").answer).toBeUndefined();
});
test("its way back leads to the superagents, also after an answer", async ({ phone, page }) => {
  const deck = await deal(phone), { question, send } = parts(deck);
  await send.tap();
  await expect(question).toHaveText(CARDS.login.question);
  await deck.locator("#deck > header").getByRole("button", { name: "Back" }).tap();
  await left(phone, page);
});
test("the one he pressed lies on top, also when it isn't the first", async ({ phone }) => {
  test.skip(process.env.OLD_PAGE === "1", "needs a page that passes on what was pressed");
  await phone.open();
  const yard = phone.t3.frame("page", "superagents"), deck = drawnFrame(phone.t3, "page", "decisions");
  await yard.locator('[data-of="main"]').tap();
  await yard.locator("#sheet").getByRole("button", { name: CARDS.small.question }).tap();
  await expect(deck.locator(".top-card h3")).toHaveText(CARDS.small.question);
  await expect(deck.locator("#deck > header small")).toHaveText("4 decisions waiting");
});
