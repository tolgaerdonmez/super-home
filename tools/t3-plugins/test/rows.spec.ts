// What the superagents mod answers, for threads the test server can't make: many workers, failures, long titles, other devices.
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "../.forge/tests/support/desk.ts";
import { THEMES, thread } from "../.forge/cli/stand/stand.ts";
import { asked, readAnswer } from "./rows.ts";

const HOME = path.resolve(import.meta.dirname, "../../.."), OWN = path.join(HOME, "orchestrators/t3/mods/superagents"), LOOK = path.join(HOME, "tmp/t3-plugins/look");
const LONG = "planner-formal: where can formal verification prove the scheduler right, a first proof and <b>what it costs</b>";
const at = (n: number) => `2030-01-01T00:${String(n).padStart(2, "0")}:00Z`;
const many = Array.from({ length: 30 }, (_, n) => thread(`Worker ${n + 1}`, { threadId: `w${n}`, id: `e:w${n}`, status: n === 7 ? "failed" : n === 9 ? "waiting-for-you" : n < 4 ? "working" : "idle", createdAt: at(n) }));
const THREADS = [
  thread("Supe", { status: "working", branch: "main" }), ...many, thread("Alone", { device: "vps", harness: "Codex" }), thread("Gone lead", { section: "settled" }), thread("Orphan"),
  thread(LONG, { threadId: "long", id: "e:long", status: "failed", project: "a-project-with-a-long-name", branch: "feature/with-a-long-name-too", model: "claude-opus-5-6" }), thread("Else"),
];
const TEAMS = [{ name: "b-main", lead: "Supe", workers: many.map((one) => one.threadId) }, { name: "a-alone", lead: "Alone", workers: [] }, { name: "c-gone", lead: "Gone lead", workers: ["Orphan"] }, { name: "d-long", lead: "long", workers: ["missing"] }];
const shown = (items: { id: string; hidden?: boolean }[]) => items.filter((one) => !one.hidden).map((one) => one.id.slice(2));

test("30 workers stand under one superagent; folded, none is left and its row says who waits", async () => {
  const open = await asked(OWN, { teams: TEAMS, threads: THREADS });
  expect(open.items.filter((one) => one.under === "e:Supe")).toHaveLength(30);
  expect(open.items[0]!.html).toContain("1 waiting for you · 1 failed · 4 working");
  const folded = await asked(OWN, { teams: TEAMS, threads: THREADS, view: { "folded:b-main": true } });
  expect(shown(folded.items)).toEqual(["Supe", "Alone", "long", "Gone lead", "Orphan", "Else"]);
  expect(folded.items[0]!.html).toContain("1 waiting for you · 1 failed");
  // Nothing the host would throw away.
  expect(readAnswer(open, new Set(THREADS.map((one) => one.id))).items.size).toBe(open.items.length);
});
test("superagents keep T3 Code's order, and one without workers has nothing to fold", async () => {
  const { items } = await asked(OWN, { teams: TEAMS, threads: THREADS });
  expect(items.filter((one) => /class="lead/.test(one.html ?? "")).map((one) => one.id)).toEqual(["e:Supe", "e:Alone", "e:long", "e:Gone lead"]);
  expect(items.find((one) => one.id === "e:Alone")!.html).not.toContain("data-toggle");
});
test("a settled superagent stands in the list with its workers, and nobody is listed twice", async () => {
  const twice = [...TEAMS, { name: "e-again", lead: "Supe", workers: ["w1", "Else"] }, { name: "f-knot", lead: "Alone", workers: ["Supe"] }];
  const { items } = await asked(OWN, { teams: twice, threads: THREADS });
  expect(items.find((one) => one.id === "e:Orphan")).toMatchObject({ under: "e:Gone lead", hidden: false });
  expect(items.find((one) => one.id === "e:Gone lead")).toMatchObject({ section: "active", stays: true, hidden: false });
  expect(items.filter((one) => one.under).some((one) => "stays" in one)).toBe(false);
  expect(new Set(items.map((one) => one.id)).size).toBe(items.length);
});
test("number jumps name the visible superagents in the drawn order", async () => {
  const headsOf = (items: { id: string; hidden?: boolean; html?: string }[]) => items.filter((one) => /class="lead/.test(one.html ?? "") && !one.hidden).map((one) => one.id);
  for (const view of [{}, { sort: "name" }, { sort: "newest" }, { show: "mine" }, { show: "mine", sort: "name" }]) {
    const { items, jumps } = await asked(OWN, { teams: TEAMS, threads: THREADS, view });
    expect(jumps).toEqual(headsOf(items).slice(0, 9));
  }
  // A pinned superagent stands first even when the names sort another first.
  const threads = [thread("Zeta", { threadId: "zeta", id: "e:zeta", section: "pinned" }), ...THREADS.filter((one) => !["e:Supe", "e:Alone"].includes(one.id))];
  const teams = [{ name: "m-main", lead: "Supe", workers: [] }, { name: "z-pinned", lead: "zeta", workers: [] }, { name: "a-alone", lead: "Alone", workers: [] }];
  const ordered = await asked(OWN, { teams, threads, view: { sort: "name" } });
  expect(ordered.jumps).toEqual(headsOf(ordered.items).slice(0, 9));
  expect(ordered.jumps[0]).toBe("e:zeta");
});
test("sorting and filters work together", async () => {
  const names = async (view: object) => shown((await asked(OWN, { teams: TEAMS, threads: THREADS, view })).items);
  expect(await names({ show: "mine" })).toEqual(["Supe", "w9"]);
  expect((await names({ show: "teams", sort: "newest" })).slice(0, 3)).toEqual(["Supe", "w29", "w28"]);
  expect((await names({ sort: "name" })).filter((id) => id.startsWith("w")).slice(0, 3)).toEqual(["w0", "w1", "w2"]);
  expect(await names({ show: "mine", sort: "name", "folded:b-main": true })).toEqual(["Supe"]);
});
test("its words follow T3 Code's language", async () => {
  const { items, controls } = await asked(OWN, { teams: TEAMS, threads: THREADS, language: "tr" });
  expect(items[0]!.html).toContain("1 seni bekliyor · 1 hata verdi · 4 çalışıyor");
  expect(controls.map((one) => one.label)).toEqual(["Göster", "Sırala"]);
  expect((await asked(OWN, { teams: TEAMS, threads: THREADS, language: "de" })).controls[0]!.label).toBe("Show");
});
test("a title can't bring markup, and a layout from anywhere stays a layout", async () => {
  const rows = { lead: { top: ["title", "title", "evil", "state:<b>"], middle: 5, bottom: ["model", "project", "branch", "count", "waiting"], density: "x" }, worker: { top: [] } };
  const { items } = await asked(OWN, { teams: TEAMS, threads: THREADS, rows });
  const html = items.find((one) => one.id === "e:long")!.html!;
  expect(html).not.toContain("<b>what");
  expect(html.match(/data-t3="title"/g)).toHaveLength(1);
  expect(html).toContain("opus-5-6");
  expect(items[1]!.html).toContain("Worker 1");
  expect(items[0]!.html).toContain("30 workers");
});
test("an older T3 Code host without harness and device still gives rows", async () => {
  const { items } = await asked(OWN, { teams: TEAMS, threads: THREADS.map(({ harness, device, ...rest }) => rest) });
  expect(items[1]!.html).toContain("Worker 1");
  expect(items[1]!.html).not.toContain("undefined");
});

const LAYOUTS = {
  start: undefined,
  everything: { lead: { top: ["title", "count", "time"], middle: ["state:words", "waiting"], bottom: ["harness:name", "device:name", "model", "project", "branch"], density: "roomy" }, worker: { top: ["state:dot", "title", "time"], bottom: ["harness:name", "device:name", "model", "project", "branch"], density: "normal" } },
  least: { lead: { top: ["title", "state:dot"], density: "compact" }, worker: { top: ["state:dot", "title"], density: "compact" } },
};
for (const [name, rows] of Object.entries(LAYOUTS)) test(`looks, ${name}: nothing sticks out at any width`, async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 760 });
  const { items } = await asked(OWN, { teams: TEAMS, threads: THREADS.filter((one) => !/^w(1[1-9]|2\d)$/.test(one.threadId)), rows });
  const drawn = items.filter((one) => one.html && !one.hidden), css = fs.readFileSync(path.join(OWN, "threads.css"), "utf8");
  const column = (theme: "light" | "dark", width: number) => `<div class="column" style="width:${width}px;${Object.entries(THEMES[theme].variables).map(([key, value]) => `${key}:${value.replaceAll('"', "'")}`).join(";")};background:var(--background);font-family:system-ui;padding:8px">${drawn.map((one) => `<div class="row" style="margin-left:${one.under ? 14 : 0}px"><template shadowrootmode="open"><style>:host{display:block}${css}</style>${one.html!.replaceAll('data-t3="time"></small>', 'data-t3="time">12m</small>').replace(/(<u data-t3="(?:harness|device)">)[^<]*/g, '$1<svg width="14" height="14"><circle cx="7" cy="7" r="6" fill="#d97757"/></svg>')}</template></div>`).join("")}</div>`;
  await page.setContent(`<body style="margin:0;display:flex">${(["dark", "light"] as const).flatMap((theme) => [320, 256, 208].map((width) => column(theme, width))).join("")}</body>`);
  const over = await page.locator(".row").evaluateAll((all) => all.map((row) => ({ by: Math.max(...[...row.shadowRoot!.querySelectorAll("*:not(style)")].filter((one) => one.getClientRects().length > 0).map((one) => { let box = one.getBoundingClientRect().right; for (let up = one.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowX === "hidden") box = Math.min(box, up.getBoundingClientRect().right); return box; })) - row.getBoundingClientRect().right, width: row.parentElement!.style.width, text: row.shadowRoot!.textContent!.slice(-60) })).filter((one) => one.by > 0.5));
  await page.screenshot({ path: path.join(LOOK, `rows-${name}.png`) });
  expect(over).toEqual([]);
});
