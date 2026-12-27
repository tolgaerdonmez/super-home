import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isHtmlVisual, Store, t3AttachmentsDir } from "./store.ts";

let home: string, attachDir: string, cwd: string, prevAttach: string | undefined;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-home-"));
  attachDir = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-attach-"));
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dhtml-cwd-"));
  fs.mkdirSync(path.join(home, "agents/main"), { recursive: true });
  fs.writeFileSync(path.join(home, "agents/main/role.md"), "x");
  fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "## job\n- status: waiting for user\n");
  fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: {} }));
  prevAttach = process.env.DECISIONS_T3_ATTACHMENTS_DIR;
  process.env.DECISIONS_T3_ATTACHMENTS_DIR = attachDir;
});
afterEach(() => {
  if (prevAttach === undefined) delete process.env.DECISIONS_T3_ATTACHMENTS_DIR; else process.env.DECISIONS_T3_ATTACHMENTS_DIR = prevAttach;
  for (const dir of [home, attachDir, cwd]) fs.rmSync(dir, { recursive: true, force: true });
});

const FLOW = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Retry flow</title></head><body><div class="box">64 &rarr; 8</div></body></html>`;
const writeFile = (name: string, content = FLOW) => { const p = path.join(cwd, name); fs.writeFileSync(p, content); return p; };
const cli = (args: string[], thread = "BOSS") => {
  const done = Bun.spawnSync(["bun", path.join(import.meta.dir, "cli.ts"), ...args], {
    cwd, env: { ...process.env, DECISIONS_HOME: home, DECISIONS_T3_ATTACHMENTS_DIR: attachDir, T3CODE_THREAD_ID: thread },
  });
  return { code: done.exitCode, out: done.stdout.toString(), err: done.stderr.toString() };
};
const ask = (id: string, ...extra: string[]) =>
  cli(["ask", id, "--agent", "main", "--task", "job", "--question", "Which flow?", "--why", "Pick a layout.", "--option", "a=Plain", "--option", "b=Grouped", "--recommend", "b", ...extra]);

const attachmentsOnDisk = () => fs.existsSync(attachDir) ? fs.readdirSync(attachDir).filter((f) => f.endsWith(".html")).sort() : [];
const record = (id: string) => JSON.parse(fs.readFileSync(path.join(home, "agents/main/decisions", `${id}.json`), "utf8"));
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

describe("HTML visual validation and storage", () => {
  test("ask --html publishes a T3-bootstrapped attachment and stores only its reference", () => {
    writeFile("flow.html");
    const r = ask("flow", "--html", "flow.html");
    expect(r.code).toBe(0);
    const d = record("flow"), v = d.html?.[0];
    expect(v).toMatchObject({ title: "Retry flow", height: 360, caption: "Retry flow" });
    expect(v.attachmentId).toMatch(new RegExp(`^decision-${UUID}-html$`));
    expect(Object.keys(v).sort()).toEqual(["attachmentId", "caption", "height", "title"]);
    expect(isHtmlVisual(v)).toBe(true);
    expect(t3AttachmentsDir()).toBe(attachDir);
    const html = fs.readFileSync(path.join(attachDir, `${v.attachmentId}.html`), "utf8");
    expect(html).toContain('name="viewport"');
    expect(html).toContain("64"); // page content untouched
    expect(html).toContain("t3-theme"); // T3 bootstrap theme bridge
    expect(html).toContain("ui/notifications/size-changed");
    // only its reference on the record: no html body string in the JSON file
    expect(fs.readFileSync(path.join(home, "agents/main/decisions/flow.json"), "utf8")).not.toContain("<!doctype");
  });

  test("title fallback from filename, custom caption via review object, entity decoding and 200 cap", () => {
    writeFile("decision-overview.html", `<!doctype html><html><head><title>  Tom &amp; Jerry  </title></head><body><p>hi</p></body></html>`);
    writeFile("plain-name.html", `<div>no head</div>`);
    expect(ask("a", "--html", "decision-overview.html").code).toBe(0);
    expect(record("a").html[0]).toMatchObject({ title: "Tom & Jerry", caption: "Tom & Jerry" });
    expect(ask("b", "--html", "plain-name.html").code).toBe(0);
    expect(record("b").html[0].title).toBe("plain-name");

    writeFile("r.html", `<div style="border:1px solid red">Review visual</div>`);
    fs.writeFileSync(path.join(cwd, "review.json"), JSON.stringify([
      { id: "i1", question: "Row 1?", options: [{ id: "x", label: "X" }, { id: "y", label: "Y" }], recommended: "x", html: { path: "r.html", height: 200, caption: "Custom caption" } },
      { id: "i2", question: "Row 2?", options: [{ id: "x", label: "X", html: "r.html" }, { id: "y", label: "Y" }], recommended: "x" },
    ]));
    const rv = cli(["ask", "rev", "--agent", "main", "--task", "job", "--question", "Pick per row", "--why", "Rows differ.", "--review", path.join(cwd, "review.json")]);
    expect(rv.code).toBe(0);
    const rd = record("rev");
    expect(rd.review[0].html).toMatchObject({ height: 200, caption: "Custom caption", title: "r" });
    expect(rd.review[1].options[0].html.caption).toBe("r");
  });

  test("rejects viewport heights, local image files, non-html, oversize and bad heights; cleans staged files", () => {
    writeFile("vh.html", `<div style="height:100vh">bad</div>`);
    writeFile("vh-declared.html", `<div style="max-height:90vh;overflow:auto">also bad</div>`);
    writeFile("localimg.html", `<div><img src="file:///etc/passwd.png"></div>`);
    writeFile("nothtml.txt", `<p>plain text</p>`);
    writeFile("big.html", `<!doctype html><html><body><p>${"x".repeat(2 * 1024 * 1024 + 64)}</p></body></html>`);
    writeFile("ok.html");
    for (const file of ["vh.html", "vh-declared.html", "localimg.html", "nothtml.txt", "big.html", "missing.html"]) {
      const r = ask(`bad-${file}`, "--html", file);
      expect(r.code).not.toBe(0);
    }
    expect(attachmentsOnDisk()).toEqual([]);
    expect(ask("h-low", "--html", "ok.html", "--html-height", "20").code).not.toBe(0);
    expect(ask("h-high", "--html", "ok.html", "--html-height", "2500").code).not.toBe(0);
    expect(ask("h-float", "--html", "ok.html", "--html-height", "300.5").code).not.toBe(0);
    expect(ask("h-orphan", "--html-height", "300").code).not.toBe(0);
    expect(attachmentsOnDisk()).toEqual([]);
  });

  test("card-level limit is 4 and failure leaves no orphan attachment files", () => {
    const files = ["1", "2", "3", "4", "5"].map((n) => { writeFile(`f${n}.html`); return `f${n}.html`; });
    const ok = ask("four", "--html", files[0]!, "--html", files[1]!, "--html", files[2]!, "--html", files[3]!);
    expect(ok.code).toBe(0);
    expect(record("four").html).toHaveLength(4);
    const before = attachmentsOnDisk();
    const tooMany = ask("five", ...files.flatMap((f) => ["--html", f]));
    expect(tooMany.code).not.toBe(0);
    expect(attachmentsOnDisk()).toEqual(before);
  });

  test("per-option --html optionId=path sets option html and rejects unknown or repeated option ids", () => {
    writeFile("opt.html");
    const r = ask("opts", "--html", "b=opt.html");
    expect(r.code).toBe(0);
    const d = record("opts");
    expect(d.html).toBeUndefined();
    expect(d.options.find((o: any) => o.id === "b").html.attachmentId).toBeTruthy();
    expect(d.options.find((o: any) => o.id === "a").html).toBeUndefined();
    expect(ask("dup", "--html", "a=opt.html", "--html", "a=opt.html").code).not.toBe(0);
  });

  test("revise replaces and clears card, option and review HTML atomically", () => {
    writeFile("one.html"); writeFile("two.html", `<html><head><title>Second</title></head><body>2</body></html>`);
    expect(ask("r", "--html", "one.html", "--html", "b=one.html").code).toBe(0);
    const firstId = record("r").html[0].attachmentId;
    expect(revise(["--html", "two.html"]).code).toBe(0);
    const next = record("r");
    expect(next.html[0].title).toBe("Second");
    expect(next.html[0].attachmentId).not.toBe(firstId);
    expect(next.options.some((o: any) => o.html)).toBe(false);

    // A failed revise keeps the old reference intact.
    writeFile("vh.html", `<div style="height: 100vh">x</div>`);
    expect(revise(["--html", "vh.html"]).code).not.toBe(0);
    expect(record("r").html[0].attachmentId).toBe(next.html[0].attachmentId);

    expect(revise(["--html-height", "300"]).code).not.toBe(0);
    expect(revise(["--html", "one.html", "--clear-html"]).code).not.toBe(0);
    expect(revise(["--clear-html"]).code).toBe(0);
    const cleared = record("r");
    expect(cleared.html).toBeUndefined();
    expect(cleared.options.every((o: any) => !("html" in o))).toBe(true);
    expect(revise(["--clear-html"]).code).toBe(0); // idempotent

    function revise(extra: string[]) {
      return cli(["revise", "r", "--why", "Updated why.", ...extra]);
    }
  });

  test("revise --clear-html clears review item and option html too", () => {
    writeFile("r.html", `<div>vis</div>`);
    fs.writeFileSync(path.join(cwd, "review.json"), JSON.stringify([
      { id: "i1", question: "Row 1?", options: [{ id: "x", label: "X", html: "r.html" }, { id: "y", label: "Y" }], recommended: "x", html: "r.html" },
    ]));
    expect(cli(["ask", "rv", "--agent", "main", "--task", "job", "--question", "Pick per row", "--why", "Rows differ.", "--review", path.join(cwd, "review.json")]).code).toBe(0);
    expect(record("rv").review[0].html).toBeTruthy();
    expect(cli(["revise", "rv", "--why", "Clear.", "--clear-html"]).code).toBe(0);
    const item = record("rv").review[0];
    expect(item.html).toBeUndefined();
    expect(item.options[0].html).toBeUndefined();
  });

  test("back-compat: old cards pass; malformed html marks record broken; missing attachment refused on write", () => {
    expect(ask("plain").code).toBe(0);
    expect(record("plain").html).toBeUndefined();
    const store = new Store(home);
    const file = path.join(home, "agents/main/decisions/plain.json");
    const base = record("plain");

    for (const bad of [
      { attachmentId: "../../etc/passwd", title: "x", height: 200, caption: "x" },
      { attachmentId: "decision-00000000-0000-0000-0000-000000000000-html", title: "x", height: "200", caption: "x" },
      { attachmentId: "decision-00000000-0000-0000-0000-000000000000-html", title: "x", height: 10, caption: "x" },
      { attachmentId: "decision-00000000-0000-0000-0000-000000000000-html", title: "x", height: 200, caption: "x", extra: 1 },
    ]) {
      fs.writeFileSync(file, JSON.stringify({ ...base, html: [bad] }));
      const read = store.read();
      expect(read.broken.some((line) => line.includes("plain.json"))).toBe(true);
      expect(read.decisions.find((d) => d.id === "plain")).toBeUndefined();
    }

    // Well-formed reference to a nonexistent attachment is refused by Store.ask/revise validation.
    fs.writeFileSync(file, JSON.stringify(base));
    expect(() => store.ask({ ...base, id: "ghost", asked: base.asked, html: [{ attachmentId: `decision-00000000-0000-0000-0000-000000000000-html`, title: "Ghost", height: 200, caption: "Ghost" }] })).toThrow(/missing|exist/i);
    expect(fs.existsSync(path.join(home, "agents/main/decisions/ghost.json"))).toBe(false);
  });
});
