import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Decision, stateOf, STEP, Store, today } from "../store.ts";
import { serve } from "./server.ts";
import { windowTheme } from "./t3-window.ts";
import { themeCss } from "./theme.ts";

let home: string, store: Store, server: ReturnType<typeof serve>, base: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "screen-"));
  fs.mkdirSync(path.join(home, "agents/main"), { recursive: true });
  fs.writeFileSync(path.join(home, "agents/main/role.md"), "x");
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "## job\n- status: waiting for user\n");
  fs.writeFileSync(path.join(home, "a.png"), "png");
  store = new Store(home);
  store.ask({ id: "go", agent: "main", task: "job", question: "Go?", why: "Ready.", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], recommended: "yes", images: ["a.png"], asked: today() });
  server = serve({ store, port: 0, theme: () => "", remote: async () => ({ host: "mac.example.ts.net:8450", login: "me@example.com" }) });
  base = `http://127.0.0.1:${server.port}`;
});
afterEach(() => { server.stop(true); fs.rmSync(home, { recursive: true }); });

const state = async () => (await (await fetch(`${base}/api/state`)).json()) as { decisions: (Decision & { wording: string })[] };
const post = async (where: string, body: object, headers: Record<string, string> = {}) => {
  const r = await fetch(base + where, { method: "POST", headers: { origin: base, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() as any };
};

test("answer, undo, postpone, ask", async () => {
  const [d] = (await state()).decisions;
  const that = { id: "go", wording: d!.wording };
  expect((await post("/api/ask", { ...that, text: "why?" })).body.decisions[0].thread[0].text).toBe("why?");
  expect((await post("/api/answer", { ...that, option: "yes", words: "ok" })).body.decisions).toEqual([]);
  expect(store.get("go").answer).toMatchObject({ option: "yes", words: "ok", via: "screen" });
  expect((await post("/api/undo", { id: "go" })).body.decisions).toHaveLength(1);
  const until = today(new Date(Date.now() + 2 * 864e5));
  expect((await post("/api/later", { ...that, until })).status).toBe(200);
  expect(stateOf(store.get("go"))).toBe("later");
  expect(((await state()) as any).postponed.go).toBe(until);
  expect((await post("/api/undo", { id: "go" })).body.decisions).toHaveLength(1);
  expect(((await state()) as any).postponed).toEqual({});
});

test("a card can be closed from the page without sending an answer", async () => {
  const [d] = (await state()).decisions, that = { id: "go", wording: d!.wording };
  expect((await post("/api/dismiss", that, { origin: "http://evil.test" })).status).toBe(403);
  expect((await post("/api/dismiss", that, { "content-type": "text/plain" })).status).toBe(403);
  const closed = await post("/api/dismiss", { ...that, why: "eski kaldı" });
  expect([closed.status, closed.body.decisions, closed.body.answered, closed.body.left]).toEqual([200, [], {}, {}]);
  expect(store.get("go")).toMatchObject({ dismissed: { why: "eski kaldı", when: expect.any(String) } });
  expect(stateOf(store.get("go"))).toBe("dismissed");
  expect((await post("/api/dismiss", that)).status).toBe(200); // safe to repeat
  expect(store.get("go").dismissed!.why).toBe("eski kaldı");
  expect((await state()).decisions).toEqual([]);
  expect((await post("/api/undo", { id: "go" })).status).toBe(409);
  expect((await post("/api/answer", { ...that, option: "yes" })).status).toBe(409);
});

test("an applied or withdrawn card cannot be closed from the page", async () => {
  const [d] = (await state()).decisions, that = { id: "go", wording: d!.wording };
  store.answer("go", "yes", "", "screen");
  store.apply("go", "done");
  const applied = await post("/api/dismiss", that);
  expect([applied.status, applied.body.error]).toEqual([409, expect.stringContaining("applied")]);
  expect(stateOf(store.get("go"))).toBe("applied");
  store.ask({ id: "gone", agent: "main", task: "job", question: "Stop?", why: "Ready.", options: [{ id: "stay", label: "Stay" }, { id: "leave", label: "Leave" }], recommended: "stay", asked: today() });
  store.withdraw("gone", "not needed");
  const withdrawn = await post("/api/dismiss", { id: "gone" });
  expect([withdrawn.status, withdrawn.body.error]).toEqual([409, expect.stringContaining("withdrawn")]);
});

test("a picture can belong to one option", async () => {
  store.revise("go", { options: [{ id: "yes", label: "Yes", image: "a.png" }, { id: "no", label: "No" }], images: undefined });
  const [d] = (await state()).decisions;
  expect(d).toMatchObject({ images: 0, options: [{ id: "yes", image: true }, { id: "no", image: false }] });
  expect((await fetch(`${base}/image/go/option/yes`)).status).toBe(200);
  expect((await fetch(`${base}/image/go/option/no`)).status).toBe(404);
  expect((await fetch(`${base}/image/go/0`)).status).toBe(404);
  expect((await post("/api/answer", { id: "go", wording: d!.wording, option: "yes" })).status).toBe(200);
});

test("documents open from the card, without scripts and without the page's rights", async () => {
  fs.writeFileSync(path.join(home, "plan.html"), "<h1>Plan</h1><script>1</script>");
  fs.writeFileSync(path.join(home, "form.pdf"), "%PDF");
  store.revise("go", { files: ["plan.html", "form.pdf"] });
  expect((await state()).decisions[0]).toMatchObject({ files: ["plan.html", "form.pdf"] });
  const plan = await fetch(`${base}/file/go/0`);
  expect(await plan.text()).toContain("<h1>Plan</h1>");
  expect(plan.headers.get("content-security-policy")).toContain("sandbox");
  expect((await fetch(`${base}/file/go/1`)).headers.get("content-type")).toBe("application/pdf");
  expect((await fetch(`${base}/file/go/2`)).status).toBe(404);
  expect((await fetch(`${base}/file/go/0`, { headers: { host: "evil.test" } })).status).toBe(403);
});

test("a review is answered in one go, and the card links to the thread that asked", async () => {
  server.stop(true);
  const runtime = { name: "t3code", whereAmI: () => null, presence: async () => "busy" as const, send: async () => {}, link: async ({ thread }: Record<string, string>) => (thread === "W" ? "https://example.com/threads/W" : null) };
  server = serve({ store, port: 0, theme: () => "", remote: async () => null, runtimes: [runtime] });
  base = `http://127.0.0.1:${server.port}`;
  const ask = (id: string, thread: string) => store.ask({ id, agent: "main", task: "job", question: "Look over", why: "Built.", options: [], recommended: null, asked: today(), asker: { runtime: "t3code", address: { thread } },
    review: [{ id: "corner", question: "Corners?", recommended: "round", options: [{ id: "round", label: "Round", image: "a.png" }, { id: "square", label: "Square" }] }] });
  ask("look", "W"); ask("gone", "X");
  const d = (await state()).decisions.find((x) => x.id === "look")!;
  expect(d).toMatchObject({ talk: true, review: [{ options: [{ image: true }, { image: false }] }] });
  expect((await fetch(`${base}/image/look/item/corner/round`)).status).toBe(200);
  expect((await fetch(`${base}/image/look/item/corner/square`)).status).toBe(404);
  const to = await fetch(`${base}/thread/look`, { redirect: "manual" });
  expect([to.status, to.headers.get("location")]).toEqual([302, "https://example.com/threads/W"]);
  expect((await fetch(`${base}/thread/gone`, { redirect: "manual" })).status).toBe(404);
  expect((await post("/api/answer", { id: "look", wording: d.wording, option: null, words: "", picks: { corner: "square" } })).status).toBe(200);
  expect(store.get("look").answer!.picks).toEqual({ corner: "square" });
});

test("notes reach the record, an unknown place saves nothing, and the old way works", async () => {
  const [d] = (await state()).decisions, that = { id: "go", wording: d!.wording };
  expect(await state()).toMatchObject({ notes: true, asked: { go: { task: "job", at: expect.stringContaining("T") } } });
  // The mod in T3 Code draws no card with a field it doesn't know, so a new one goes beside the cards.
  expect(Object.keys(d!).filter((key) => ["task", "at", "notes"].includes(key))).toEqual([]);
  expect((await post("/api/answer", { ...that, option: "yes", words: "", notes: { nope: "x" } })).status).toBe(409);
  expect(stateOf(store.get("go"))).toBe("open");
  expect((await post("/api/answer", { ...that, option: null, words: "", notes: { no: "ama küçük" } })).status).toBe(200);
  expect(store.get("go").answer).toMatchObject({ option: null, notes: { no: "ama küçük" } });
  await post("/api/undo", { id: "go" });
  expect((await post("/api/answer", { ...that, option: "yes", words: "" })).status).toBe(200);
  expect(store.get("go").answer).not.toHaveProperty("notes");
});

test("the page knows when an answer goes, and that more cards of the same agent make it wait", async () => {
  const boss = { active: { id: "t3:B" }, workers: { W: { task: "job: x" } } };
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify(boss));
  const left = async () => ((await state()) as any).left, asker = { runtime: "t3code", address: { thread: "W" } };
  const ask = (id: string, more = {}) => store.ask({ id, agent: "main", task: "job", question: `${id}?`, why: "x", options: [], recommended: null, asked: today(), ...more });
  expect(await left()).toEqual({});
  store.answer("go", "yes", "", "screen");
  expect((await left()).go).toBeWithin(57, 61);
  ask("own");
  expect((await left()).go).toBeWithin(177, 181);
  store.withdraw("own", "x"); ask("w", { asker }); // another agent's card holds nothing up
  expect((await left()).go).toBeWithin(57, 61);
  store.answer("w", null, "tamam", "chat");
  expect(await left()).toEqual({ go: expect.any(Number), w: expect.any(Number) });
  expect((await left()).w).toBeLessThan(6);
});

test("a card several agents wait for stands there once and names them", async () => {
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:B" }, workers: { W: { task: "job: x" } } }));
  store.revise("go", { step: true, options: STEP, recommended: null });
  store.join("go", { agent: "main", task: "job", why: "Then I start", asker: { runtime: "t3code", address: { thread: "W" } } });
  const [d, ...rest] = (await state()).decisions;
  expect([d!.id, rest]).toEqual(["go", []]);
  expect(d).not.toHaveProperty("joined"); // the mod in T3 Code draws no card with a field it doesn't know
  expect(((await state()) as any).joined).toEqual({ go: [{ id: "go-job", agent: "main", worker: "job: x", talk: false, why: "Then I start" }] });
  const that = { id: "go", wording: d!.wording };
  const sent = (await post("/api/answer", { ...that, option: "done", words: "" })).body;
  expect([sent.decisions, sent.answered.go]).toEqual([[], "soon"]);
  store.heard("go", store.get("go").answer!.when, true);
  expect(((await state()) as any).answered.go).toBe("soon"); // the other one doesn't know it yet
  expect((await post("/api/undo", { id: "go" })).body.decisions).toHaveLength(1);
  await post("/api/answer", { ...that, option: "done", words: "" });
  store.apply("go-job", "started");
  expect((await post("/api/undo", { id: "go" })).status).toBe(409);
  store.apply("go", "x");
  expect(((await state()) as any).answered.go).toBe("applied");
});

test("a changed or answered question is not answered by an old page", async () => {
  const [d] = (await state()).decisions;
  store.revise("go", { question: "Go now?" });
  expect((await post("/api/answer", { id: "go", wording: d!.wording, option: "yes" })).status).toBe(409);
  store.answer("go", "no", "", "chat");
  const [now] = [await post("/api/answer", { id: "go", wording: d!.wording, option: "yes" })];
  expect(now.body.error).toContain("artık beklemiyor");
  store.apply("go", "done");
  expect((await post("/api/undo", { id: "go" })).status).toBe(409);
  expect(store.get("go").answer!.option).toBe("no");
});

test("other pages and names cannot get in", async () => {
  const [d] = (await state()).decisions;
  const body = { id: "go", wording: d!.wording, option: "yes" };
  expect((await post("/api/answer", body, { origin: "http://evil.test" })).status).toBe(403);
  expect((await post("/api/answer", body, { "content-type": "text/plain" })).status).toBe(403);
  expect((await fetch(`${base}/api/state`, { headers: { host: "evil.test" } })).status).toBe(403);
  expect(stateOf(store.get("go"))).toBe("open");
  expect((await fetch(`${base}/image/go/0`)).status).toBe(200);
  expect((await fetch(`${base}/image/go/1`)).status).toBe(404);
});

test("over the tailnet, only the owner gets in", async () => {
  const host = "mac.example.ts.net:8450", me = "me@example.com";
  const get = (headers: Record<string, string>) => fetch(`${base}/api/state`, { headers }).then((r) => r.status);
  expect(await get({ host, "tailscale-user-login": me })).toBe(200);
  expect(await get({ host, "tailscale-user-login": "other@example.com" })).toBe(403);
  expect(await get({ host })).toBe(403);
  expect(await get({ host: "evil.test", "tailscale-user-login": me })).toBe(403);
  const [d] = (await state()).decisions;
  const body = { id: "go", wording: d!.wording, option: "yes" }, from = { host, "tailscale-user-login": me };
  expect((await post("/api/answer", body, { ...from, origin: `http://${host}` })).status).toBe(403);
  expect((await post("/api/answer", body, { ...from, origin: "https://evil.test" })).status).toBe(403);
  expect((await post("/api/answer", body, { ...from, origin: `https://${host}` })).status).toBe(200);
});

test("without a window, the theme comes from T3 Code's settings file", () => {
  const write = (settings: object, theme?: object) => {
    fs.mkdirSync(path.join(home, "themes"), { recursive: true });
    fs.writeFileSync(path.join(home, "settings.json"), JSON.stringify(settings));
    if (theme) fs.writeFileSync(path.join(home, "themes/mine.json"), JSON.stringify(theme));
  };
  expect(themeCss(path.join(home, "nothing"), null)).toContain("--background:#fcfcfc");
  const theme = { appearance: "dark", canvas: "#112233", accent: "#445566", colors: { text: "#eeeeee", border: "url(http://x)" }, variants: { light: { canvas: "#fafafa" } } };
  write({ defaultTheme: "mine", defaultAppearance: "dark" }, theme);
  expect(themeCss(home, null)).toContain("color-scheme:dark;--background:#112233;--foreground:#eeeeee");
  expect(themeCss(home, null)).not.toContain("url(");
  write({ defaultTheme: "mine", defaultAppearance: "system" });
  expect(themeCss(home, null)).toMatch(/--background:#fafafa.*prefers-color-scheme:dark.*--background:#112233/);
  write({ defaultTheme: "../secret" });
  expect(themeCss(home, null)).toContain("--background:#fcfcfc");
  write({ defaultTheme: "t3-chat", defaultAppearance: "light" });
  expect(themeCss(home, null)).toContain("--background:oklch(0.982446 0.010114 325.653)");
});

test("the theme picked in T3 Code's window wins", () => {
  const css = (kept: Record<string, string>) => themeCss(path.join(home, "nothing"), kept);
  const themes = JSON.stringify([{ id: "tokyo", appearance: "dark", colors: { canvas: "#1a1b26", text: "#c0caf5" } }]);
  expect(css({ theme: "t3-chat", "theme-appearance-mode": "system" })).toMatch(/^:root\{color-scheme:light.*0\.982446.*prefers-color-scheme:dark.*color-scheme:dark/);
  expect(css({ theme: "tokyo", "theme-appearance-mode": "dark", "themes:v1": themes })).toContain("--background:#1a1b26");
  // Another theme for dark only. A theme that has no light half is not used for light.
  const mixed = css({ theme: "grove", "theme-appearance-mode": "system", "themes:v1": themes, "theme-halves:v1": '{"light":"tokyo","dark":"tokyo"}' });
  expect(mixed).toMatch(/^:root\{color-scheme:light;--background:oklch\(0\.972369.*dark\)\{:root\{color-scheme:dark;--background:#1a1b26/);
  expect(css({ theme: "light" })).toStartWith(":root{color-scheme:light;--background:#fcfcfc");
  expect(css({ theme: "unknown" })).toBe(themeCss(path.join(home, "nothing"), null));
});

test("T3 Code's window storage is read, newest value first", () => {
  const folder = path.join(home, "leveldb");
  fs.mkdirSync(folder, { recursive: true });
  const varint = (n: number) => { const b = []; for (; n > 127; n = Math.floor(n / 128)) b.push((n % 128) | 128); return Buffer.from([...b, n]); };
  const sized = (b: Buffer) => Buffer.concat([varint(b.length), b]);
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
  const key = (name: string) => Buffer.from(`_t3code://app\0\x01t3code:${name}`, "latin1");
  const log = (at: number, ...entries: [string, Buffer | null][]) => {
    const batch = Buffer.concat([u64(BigInt(at)), u32(entries.length), ...entries.flatMap(([k, v]) => [Buffer.from([v ? 1 : 0]), sized(key(k)), ...(v ? [sized(v)] : [])])]);
    const parts: Buffer[] = [];
    for (let p = 0, used = 0; p < batch.length; ) { // records are cut at every 32 KB
      const size = Math.min(32768 - used - 7, batch.length - p), first = p === 0, end = p + size === batch.length;
      const head = Buffer.alloc(7); head.writeUInt16LE(size, 4); head[6] = first && end ? 1 : first ? 2 : end ? 4 : 3;
      parts.push(head, batch.subarray(p, p += size)); used = (used + 7 + size) % 32768;
    }
    return Buffer.concat(parts);
  };
  const block = (key: Buffer, value: Buffer) => Buffer.concat([varint(0), varint(key.length), varint(value.length), key, value, u32(0), u32(1)]);
  const table = (name: string, at: number, value: string) => {
    const data = block(Buffer.concat([key(name), u64((BigInt(at) << 8n) | 1n)]), Buffer.from(`\x01${value}`));
    const packed = Buffer.concat([varint(data.length), Buffer.from([60 << 2, data.length - 1]), data]); // snappy, as one literal
    const index = block(Buffer.from("z"), Buffer.concat([varint(0), varint(packed.length)]));
    const footer = Buffer.alloc(48); Buffer.concat([varint(0), varint(0), varint(packed.length + 5), varint(index.length)]).copy(footer);
    footer.writeBigUInt64LE(0xdb4775248b80fb57n, 40);
    return Buffer.concat([packed, Buffer.from([1, 0, 0, 0, 0]), index, Buffer.alloc(5), footer]);
  };
  expect(windowTheme(path.join(home, "no-window"))).toBeNull();
  fs.writeFileSync(path.join(folder, "000001.ldb"), table("theme", 5, "ocean"));
  expect(windowTheme(folder)).toEqual({ theme: "ocean" });
  const label = "Gökyüzü".repeat(6000); // longer than a block, and stored as UTF-16
  const write = log(9, ["theme", Buffer.from("\x01grove")], ["themes:v1", Buffer.concat([Buffer.from([0]), Buffer.from(label, "utf16le")])], ["composer", Buffer.from("\x01x")]);
  fs.writeFileSync(path.join(folder, "000002.log"), write);
  expect(windowTheme(folder)).toEqual({ theme: "grove", "themes:v1": label });
  fs.writeFileSync(path.join(folder, "000002.log"), Buffer.concat([write, Buffer.from([0, 0, 0, 0, 99, 0, 1, 7])])); // half-written
  expect(windowTheme(folder)!.theme).toBe("grove");
  fs.writeFileSync(path.join(folder, "000003.ldb"), "half a table");
  expect(windowTheme(folder)!.theme).toBe("grove");
  fs.rmSync(path.join(folder, "000003.ldb"));
  fs.writeFileSync(path.join(folder, "000004.log"), log(20, ["theme", null]));
  expect(windowTheme(folder)!.theme).toBeUndefined();
});
