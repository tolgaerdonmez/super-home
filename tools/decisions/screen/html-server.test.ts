import { afterEach, beforeEach, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { publishHtml } from "../t3-html.ts";
import { stateOf, Store } from "../store.ts";
import { serve } from "./server.ts";

let home: string, attachDir: string, cwd: string, store: Store, server: ReturnType<typeof serve>, base: string, prevAttach: string | undefined;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-screen-home-"));
  attachDir = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-screen-attach-"));
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-screen-cwd-"));
  fs.mkdirSync(path.join(home, "agents/main"), { recursive: true });
  fs.writeFileSync(path.join(home, "agents/main/role.md"), "x");
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "## job\n- status: waiting for user\n");
  prevAttach = process.env.DECISIONS_T3_ATTACHMENTS_DIR;
  process.env.DECISIONS_T3_ATTACHMENTS_DIR = attachDir;
  store = new Store(home);
  server = serve({ store, port: 0, theme: () => "", remote: async () => ({ host: "mac.example.ts.net:8450", login: "me@example.com" }) });
  base = `http://127.0.0.1:${server.port}`;
});
afterEach(() => {
  server.stop(true);
  if (prevAttach === undefined) delete process.env.DECISIONS_T3_ATTACHMENTS_DIR; else process.env.DECISIONS_T3_ATTACHMENTS_DIR = prevAttach;
  for (const dir of [home, attachDir, cwd]) fs.rmSync(dir, { recursive: true, force: true });
});

const askVisual = (id: string) => {
  const src = path.join(cwd, `${id}.html`);
  fs.writeFileSync(src, `<!doctype html><html><head><title>${id} chart</title></head><body><svg width="10" height="10"><rect width="10" height="10"/></svg></body></html>`);
  const v = publishHtml(src, { height: 180 }).visual;
  store.ask({
    id, agent: "main", task: "job", question: `Question ${id}?`, why: "Because.",
    options: [{ id: "yes", label: "Yes", html: v }, { id: "no", label: "No" }], recommended: "yes", html: [v], asked: "2030-01-01",
  });
  return v;
};
const getState = async () => (await (await fetch(`${base}/api/state`)).json()) as { decisions: any[] };
const post = async (where: string, body: object) => fetch(base + where, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });

test("/api/state exposes html references and wording tracks html changes", async () => {
  const v = askVisual("vis");
  const [card] = (await getState()).decisions;
  expect(card.html).toEqual([v]);
  expect(card.options[0].html).toEqual(v);
  expect(card.wording).toBeTruthy();
  const wording = card.wording;
  // Another card with different html wording differs; an html-only change also changes wording.
  fs.writeFileSync(path.join(cwd, "other.html"), `<html><body>other</body></html>`);
  const v2 = publishHtml(path.join(cwd, "other.html"), { height: 180 }).visual;
  store.revise("vis", { html: [v2] });
  const after = (await getState()).decisions[0];
  expect(after.wording).not.toBe(wording);
  expect(after.html[0].attachmentId).toBe(v2.attachmentId);
});

test("/html-file serves only HTML listed on the card, with scriptless CSP and safe MIME", async () => {
  const v = askVisual("served");
  const r = await fetch(`${base}/html-file/served/0`);
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toContain("text/html");
  const csp = r.headers.get("content-security-policy") ?? "";
  expect(csp).toContain("sandbox");
  expect(csp).not.toContain("allow-scripts");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(await r.text()).toContain("served chart");

  // Out-of-range index, unknown card, non-numeric index, path traversal -> refused, never 200 HTML.
  expect((await fetch(`${base}/html-file/served/5`)).status).not.toBe(200);
  expect((await fetch(`${base}/html-file/nope/0`)).status).not.toBe(200);
  expect((await fetch(`${base}/html-file/served/abc`)).status).not.toBe(200);
  expect((await fetch(`${base}/html-file/${v.attachmentId}/0`)).status).not.toBe(200); // key is decision id
  expect((await fetch(`${base}/html-file/served/..%2f0`)).status).not.toBe(200);
});

test("/html-file refuses symlinks escaping T3's attachments folder", async () => {
  const v = askVisual("escape");
  const secret = path.join(cwd, "secret.html");
  fs.writeFileSync(secret, "SECRET-OUTSIDE");
  const target = path.join(attachDir, `${v.attachmentId}.html`);
  fs.rmSync(target);
  fs.symlinkSync(secret, target);
  const r = await fetch(`${base}/html-file/escape/0`);
  expect(r.status).not.toBe(200);
  expect(await r.text()).not.toContain("SECRET-OUTSIDE");
});

test("HTML cards answer, ask and dismiss like native cards; scriptless page has no iframe", async () => {
  askVisual("ans");
  askVisual("close-me");
  const [a, c] = (await getState()).decisions;
  expect((await post("/api/answer", { id: a.id, wording: a.wording, option: "yes", words: "" })).status).toBe(200);
  expect(store.get("ans").answer?.option).toBe("yes");
  expect((await post("/api/dismiss", { id: c.id, wording: c.wording, why: "kapandı" })).status).toBe(200);
  expect(stateOf(store.get("close-me"))).toBe("dismissed");

  const page = await (await fetch(`${base}/`)).text();
  expect(page).toContain('src="/screen.js"');
  expect(page).not.toContain("/html-file/");
});
