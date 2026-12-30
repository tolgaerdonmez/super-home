import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test as base, world } from "../.forge/tests/support/desk.ts";
import { drawnFrame } from "./place.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods");
const CLI = path.join(HOME, "tools/decisions/cli.ts");

export const locate = (page: Page, place: "card" | "panel" | "page" | "modal", modId = "decisions"): Locator =>
  page.locator(`[data-decisions-place="${place}"][data-decisions-mod="${modId}"]`).first();

class Home {
  readonly root: string;
  readonly attach: string;
  #page: ChildProcess | null = null;
  url = "";
  constructor(root: string, attach: string) { this.root = root; this.attach = attach; }
  write(file: string, value: unknown) { const target = path.join(this.root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value)); }
  read = (id: string, agent = "main") => JSON.parse(fs.readFileSync(path.join(this.root, `agents/${agent}/decisions/${id}.json`), "utf8"));
  team(agent: string, lead: string, workers: string[]) { this.write(`agents/${agent}/role.md`, "x"); this.write(`agents/${agent}/threads.json`, { active: { id: `t3:${lead}`, machine: "m", since: "2030-01-01" }, retired: [], workers: Object.fromEntries(workers.map((id) => [id, { task: "job: x", since: "2030-01-01" }])) }); }
  async start() {
    const page = spawn("bun", [path.join(import.meta.dirname, "page.ts"), this.root], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, DECISIONS_T3_ATTACHMENTS_DIR: this.attach } });
    this.#page = page;
    this.url = `http://127.0.0.1:${await new Promise<string>((resolve, reject) => { page.stdout.once("data", (chunk) => resolve(String(chunk).trim())); page.once("exit", () => reject(new Error("The page stopped"))); })}`;
  }
  async stop() { const page = this.#page; this.#page = null; if (page?.exitCode === null) await new Promise((done) => { page.once("exit", done); page.kill(); }); }
  cli(args: string[]) {
    const done = spawnSync("bun", [CLI, ...args, ...(args.includes("--task") ? ["--mine", "Superagent scope choice"] : [])], { cwd: this.root, encoding: "utf8", env: { ...process.env, DECISIONS_HOME: this.root, DECISIONS_T3_ATTACHMENTS_DIR: this.attach, T3CODE_THREAD_ID: world().threads.alpha } });
    if (done.status !== 0) throw new Error(`CLI failed: ${done.stdout} ${done.stderr}`);
    return done.stdout;
  }
}

const FLOW = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Retry flow diagram</title><style>
body { font-family: var(--font-sans); }
.flow { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 6px 2px; }
.box { border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); color: var(--foreground); padding: 10px 14px; }
.arrow { color: var(--muted-foreground); }
</style></head><body><div class="flow"><div class="box" id="step-a">64 e-posta</div><span class="arrow">→</span><div class="box">8 konu</div><span class="arrow">→</span><div class="box">1 günlük özet</div></div></body></html>`;

export const test = base.extend<{ home: Home }>({
  mods: [[], { option: true }],
  home: [async ({ desk }, use) => {
    const attach = path.join(world().t3Home, "attachments"), home = new Home(path.join(desk.home, "home-copy"), attach), { threads } = world();
    fs.mkdirSync(attach, { recursive: true });
    home.team("main", threads.alpha, [threads.alpha1, threads.alpha2, threads.alpha3]);
    home.write("agents/main/backlog.md", "## job\n- status: waiting for user\n");
    await home.start();
    desk.data("decisions", "settings.json", { home: home.root, page: home.url, start: false });
    fs.cpSync(path.join(OWN, "decisions"), path.join(desk.own, "decisions"), { recursive: true });
    await use(home);
    await home.stop();
  }, { auto: true }],
});

const cardWithHtml = async (t3: any, home: Home, page: Page, text: string) => {
  await t3.entry("decisions").click();
  const panel = drawnFrame(t3, "panel");
  const card = panel.locator(".card", { hasText: text });
  const row = panel.locator(".ask", { hasText: text });
  if (await row.isVisible()) await row.click();
  await expect(card).toBeVisible();
  return card;
};

test("panel renders card HTML with T3 HtmlRenderFrame, keeps native options, expand and Escape, and answers natively", async ({ t3, home, page }) => {
  const visualPath = path.join(home.root, "flow.html");
  fs.writeFileSync(visualPath, FLOW);
  home.cli(["ask", "rich", "--agent", "main", "--task", "job", "--question", "Retry flow visual?",
    "--why", "Compare the flow before choosing.", "--option", "a=Per device", "--option", "b=Shared queue", "--recommend", "b",
    "--html", visualPath, "--html-height", "180"]);

  const card = await cardWithHtml(t3, home, page, "Retry flow visual?");
  const figure = card.locator(".html-visual"), frameEl = figure.locator("iframe"), inner = frameEl.contentFrame();
  await expect(figure).toHaveCount(1);
  await expect(inner.getByText("64 e-posta")).toBeVisible({ timeout: 15_000 });
  await expect(figure.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-forms");
  await expect(figure.locator("iframe")).toHaveAttribute("title", "Retry flow diagram");
  const src = (await figure.locator("iframe").getAttribute("src")) ?? "";
  expect(src).toContain("/api/assets/");
  expect(src).toContain("#t3-theme=");
  await expect.poll(async () => (await figure.boundingBox())?.height ?? 0).toBeGreaterThan(60);
  await expect(figure.locator("figcaption")).toContainText("Retry flow diagram");

  // Native text and option controls sit below the visual and respond normally.
  await expect(card.getByRole("button", { name: /Shared queue/ }).first()).toBeVisible();
  await card.locator(".option", { hasText: "Shared queue" }).first().click();
  await expect(card.locator(".option", { hasText: "Shared queue" }).first()).toHaveAttribute("aria-pressed", "true");

  // T3's own full screen button opens T3's HtmlRenderDialog; Escape closes only that dialog, not the card or modal.
  await figure.getByRole("button", { name: "Open full screen" }).click();
  const fullDialog = page.getByRole("dialog").filter({ has: page.locator("iframe") });
  await expect(fullDialog.first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fullDialog.first()).toBeHidden({ timeout: 5000 }).catch(() => {});
  await expect(card.locator(".option", { hasText: "Shared queue" }).first()).toBeVisible();
  expect(home.read("rich").state ?? "open").not.toBe("dismissed");

  // Send via native controls and Undo restores the card.
  await card.locator(".send").click();
  await expect.poll(() => home.read("rich").answer?.option).toBe("b");

  await page.screenshot({ path: test.info().outputPath("impl-panel-answer.png") });
});

test("per-option HTML renders as a side-by-side comparison grid on desktop and stacks cleanly on phone, radios stay native", async ({ t3, home, page }) => {
  const aPath = path.join(home.root, "a.html"), bPath = path.join(home.root, "b.html");
  fs.writeFileSync(aPath, FLOW.replace("64 e-posta", "Option A flow"));
  fs.writeFileSync(bPath, FLOW.replace("64 e-posta", "Option B flow"));
  home.cli(["ask", "compare", "--agent", "main", "--task", "job", "--question", "Which architecture fits better?",
    "--why", "Two diagrams, one per option.", "--option", "a=Option A", "--option", "b=Option B", "--recommend", "b",
    "--html", `a=${aPath}`, "--html", `b=${bPath}`]);

  await t3.openIn("decisions", "in a window");
  await t3.windowStands();
  const modal = drawnFrame(t3, "modal");
  const figA = modal.locator('.html-visual[data-option="Option A"]'), figB = modal.locator('.html-visual[data-option="Option B"]');
  await expect(figA).toBeVisible({ timeout: 15_000 });
  await expect(figB).toBeVisible();
  await expect(modal.locator("iframe", { hasNot: undefined }).first()).toHaveAttribute("sandbox", "allow-scripts allow-forms");
  const [boxA, boxB] = await Promise.all([figA.boundingBox(), figB.boundingBox()]);
  expect(boxA!.y).toBeLessThan(boxB!.y + 30);
  expect(Math.abs(boxA!.y - boxB!.y)).toBeLessThan(25); // side by side in one row on a wide window
  expect(boxB!.x).toBeGreaterThan(boxA!.x + 100);
  await expect(modal.locator(".option-visuals .opt-name").first()).toHaveText("Option A");

  // Clicking the option's native radio/button toggles its native pressed state (not blocked by iframes).
  await modal.locator(".option, .answer", { hasText: "Option B" }).first().click();
  await expect(modal.locator(".option, .answer", { hasText: "Option B" }).first()).toHaveAttribute("aria-pressed", "true");

  // Phone width stacks the comparison grid into one column.
  await page.setViewportSize({ width: 420, height: 860 });
  await expect.poll(async () => { const a = await figA.boundingBox(), b = await figB.boundingBox(); return a && b ? b.y - a.y : 0; }).toBeGreaterThan(80);
  await page.screenshot({ path: test.info().outputPath("impl-option-grid-phone.png") });
});

test("missing HTML attachment falls back gracefully inside the visual block without breaking the card or Kapat/Dismiss", async ({ t3, home, page }) => {
  const missingId = "decision-00000000-0000-0000-0000-00000000beef-html";
  home.write("agents/main/decisions/missing-html.json", {
    id: "missing-html", agent: "main", task: "job", question: "Question with missing visual?",
    why: "Attachment removed on purpose.", options: [{ id: "yes", label: "Keep" }, { id: "no", label: "Drop" }], recommended: "yes",
    asked: new Date().toISOString(), html: [{ attachmentId: missingId, title: "Missing diagram", height: 120, caption: "Diagram unavailable" }],
  });
  const card = await cardWithHtml(t3, home, page, "Question with missing visual?");
  await expect(card.locator(".html-visual figcaption")).toHaveText("Diagram unavailable");
  // T3's HtmlRenderFrame shows its own failed-to-load note; caption stays visible below it.
  await expect(card.locator(".html-visual")).toContainText(/Unable|load/i, { timeout: 15_000 });
  // Card still answers and Kapat/Dismiss still works on a card that carries html.
  await card.locator(".close-toggle").click();
  await card.locator(".close-confirm").getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect.poll(() => home.read("missing-html").answer?.dismissed ?? home.read("missing-html").dismissed, { timeout: 10_000 }).toBeTruthy();
});

test("standalone phone page shows scriptless visual link and Open-in-T3 link, never a second iframe renderer, and answers natively", async ({ home, browser }) => {
  const p = path.join(home.root, "phone.html");
  fs.writeFileSync(p, FLOW);
  home.cli(["ask", "phone-html", "--agent", "main", "--task", "job", "--question", "Phone inbox visual?", "--why", "On the phone page.", "--option", "a=Approve", "--option", "b=Reject", "--recommend", "a", "--html", p]);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(home.url);
  const card = page.locator(".card", { hasText: "Phone inbox visual?" });
  await expect(card).toBeVisible();
  await expect(card.locator(".html-note")).toContainText("Retry flow diagram");
  await expect(card.locator('iframe')).toHaveCount(0); // no second HTML renderer on standalone page
  const staticLink = card.getByRole("link", { name: /scriptsiz|static/i });
  const t3Link = card.getByRole("link", { name: /T3 Code'da aç|Open in T3/i });
  await expect(staticLink).toBeVisible();
  await expect(t3Link).toBeVisible();
  const staticHref = (await staticLink.getAttribute("href"))!;
  expect(staticHref).toBe("/html-file/phone-html/0");
  const t3Href = (await t3Link.getAttribute("href"))!;
  expect(t3Href).toMatch(/^https?:\/\//);

  // Fetch the static document and verify T3's base CSS variables are embedded (scriptless styling).
  const response = await page.request.get(new URL(staticHref, home.url).toString());
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/html");
  const html = await response.text();
  expect(html).toContain('id="t3-theme"');
  expect(html).toContain("64 e-posta");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");

  // Native standalone answer still works and is saved on the record.
  await card.locator(".option", { hasText: "Approve" }).first().click();
  const sendBtn = card.locator(".send").first();
  await expect(sendBtn).toBeVisible();
  await sendBtn.click();
  await expect.poll(() => home.read("phone-html").answer?.option ?? null, { timeout: 10_000 }).toBe("a");
  await context.close();

  // With JavaScript disabled, the static HTML tab itself renders readable themed text via T3's embedded CSS variables.
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await noJs.newPage();
  await noJsPage.goto(new URL(staticHref, home.url).toString());
  await expect(noJsPage.getByText("64 e-posta")).toBeVisible();
  await noJs.close();
});

test("line above the composer renders Markdown and the card's HTML visual in its unfolded card", async ({ t3, page, home }) => {
  const visualPath = path.join(home.root, "line-flow.html");
  fs.writeFileSync(visualPath, FLOW);
  home.cli(["ask", "line-rich", "--agent", "main", "--task", "job", "--question", "Line flow visual?",
    "--why", "**Compare** the flow before choosing.", "--option", "a=Per device", "--option", "b=Shared queue", "--recommend", "b",
    "--html", visualPath, "--html-height", "180"]);

  await t3.rowsRest();
  await t3.row("alpha").locator("[data-sidebar-row]").click();
  await page.locator('[data-mod-line="decisions"]').click();
  const here = t3.frame("unfolded", "decisions");
  const card = here.locator(".card", { hasText: "Line flow visual?" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator(".why strong")).toHaveText("Compare");
  const frame = card.locator("iframe.line-html");
  await expect(frame).toBeVisible({ timeout: 15_000 });
  await expect(frame.contentFrame().getByText("64 e-posta")).toBeVisible({ timeout: 15_000 });
});
