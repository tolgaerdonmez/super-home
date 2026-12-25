import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Orchestrator } from "../../orchestrators/orchestrator.ts";
import { Courier } from "./deliver.ts";
import { messageCard, openMessageCard } from "./message-card.ts";
import { stateOf, Store } from "./store.ts";

const card = (question = "Which layout should the page use?", options = "1. Grid (recommended)\n2. List", why = "Sayfa hazır ve testler geçiyor.") =>
  `${why}\n\n**${question}**\n\n${options}`;

describe("the message card format", () => {
  test("a bold question, the paragraph above it, and numbered options with one recommended", () => {
    expect(messageCard(card())).toEqual({
      question: "Which layout should the page use?",
      why: "Sayfa hazır ve testler geçiyor.",
      options: [{ label: "Grid", recommended: true }, { label: "List", recommended: false }],
    });
    expect(messageCard(card(undefined, "1. Grid\n2. List (önerilen)"))).toEqual({
      question: "Which layout should the page use?",
      why: "Sayfa hazır ve testler geçiyor.",
      options: [{ label: "Grid", recommended: false }, { label: "List", recommended: true }],
    });
    expect(messageCard(card(undefined, "1. Grid (RECOMMENDED)\n2. List"))!.options[0]).toEqual({ label: "Grid", recommended: true });
  });

  test("two to four options, also without a blank line before them, and a why paragraph of several lines", () => {
    expect(messageCard(card(undefined, "1. A (recommended)\n2. B"))!.options).toHaveLength(2);
    expect(messageCard(card(undefined, "1. A (recommended)\n2. B\n3. C\n4. D"))!.options).toHaveLength(4);
    expect(messageCard(`**Which?**\n1. A (recommended)\n2. B`)).toBeNull(); // why is missing
    const text = "First line of why\nsecond line of why\n\n**Which?**\n\n1. A (recommended)\n2. B";
    expect(messageCard(text)!.why).toBe("First line of why second line of why");
    expect(messageCard(`Satır bir\ndevam.\n\n**Hangisi?**\n1. Evet (önerilen)\n2. Hayır`)!.options[0]).toEqual({ label: "Evet", recommended: true });
  });

  test("rejects anything but the exact ending", () => {
    const no = (text: string) => expect(messageCard(text)).toBeNull();
    no(card(undefined, "1. Only (recommended)"));
    no(card(undefined, "1. A (recommended)\n2. B\n3. C\n4. D\n5. E"));
    no(card(undefined, "1. A\n2. B"));
    no(card(undefined, "1. A (recommended)\n2. B (önerilen)"));
    no(card(undefined, "1. A\n2. B (recommended) now"));
    no(card(undefined, "1. A (recommended)\n3. B"));
    no(card(undefined, "2. A (recommended)\n3. B"));
    no(card(undefined, "1) A (recommended)\n2) B"));
    no("Sayfa hazır.\n\nWhich layout?\n\n1. Grid (recommended)\n2. List");
    no("Sayfa hazır.\n\n**Which layout**\n\n1. Grid (recommended)\n2. List");
    no("Sayfa hazır.\n\n*Which layout?*\n\n1. Grid (recommended)\n2. List");
    no("Sayfa hazır.\n\n**Which layout?** please\n\n1. Grid (recommended)\n2. List");
    no("Sayfa hazır.\n\n**?**\n\n1. Grid (recommended)\n2. List");
    no(`**Which?**\n\n1. A (recommended)\n2. B`); // no why
    no("Sayfa hazır.\n**Which?**\n\n1. A (recommended)\n2. B"); // why is not separated by a blank line
    no(`Sayfa hazır.\n\n**Which?**\n\n\n1. A (recommended)\n2. B`); // more than one blank line
    no(`Sayfa hazır.\n\n**Which?**\nProse between.\n\n1. A (recommended)\n2. B`);
    no(`${card()}\n\nThat is all.`);
  });

  test("enforces the inbox limits", () => {
    expect(messageCard(card(`Q${"x".repeat(138)}?`))).not.toBeNull(); // 140
    expect(messageCard(card(`Q${"x".repeat(139)}?`))).toBeNull(); // 141
    expect(messageCard(card(undefined, `1. ${"x".repeat(60)} (recommended)\n2. B`))).not.toBeNull();
    expect(messageCard(card(undefined, `1. ${"x".repeat(61)} (recommended)\n2. B`))).toBeNull();
    expect(messageCard(card(undefined, undefined, "x".repeat(400)))).not.toBeNull();
    expect(messageCard(card(undefined, undefined, "x".repeat(401)))).toBeNull();
  });
});

describe("a card opens from the end of a message", () => {
  let home: string, store: Store;
  const TASK = `[T3 Code: the agent in T3 thread "BOSS" sent this message, not the user.]\n\nYou are a worker.`;
  const at = (thread: string) => ({ runtime: "t3code", address: { thread } });
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "message-card-"));
    fs.mkdirSync(path.join(home, "agents/main"), { recursive: true });
    fs.symlinkSync(path.resolve(import.meta.dir, "../../orchestrators"), path.join(home, "orchestrators"));
    fs.writeFileSync(path.join(home, "agents/main/role.md"), "x");
    fs.writeFileSync(path.join(home, "agents/main/backlog.md"), "# Backlog\n\n## job\n- status: queued\n\n## main\n- status: waiting for user\n");
    fs.writeFileSync(path.join(home, "agents/main/threads.json"), JSON.stringify({ active: { id: "t3:BOSS" }, workers: { W: { task: "job: build it" } } }));
    store = new Store(home);
  });
  afterEach(() => fs.rmSync(home, { recursive: true }));

  const run = (command: string[], thread: string, input = "") => {
    const done = Bun.spawnSync(command, { env: { ...process.env, DECISIONS_HOME: home, T3CODE_THREAD_ID: thread }, stdin: Buffer.from(input) });
    return { code: done.exitCode, out: done.stdout.toString(), err: done.stderr.toString() };
  };
  /** Ends a turn whose last user entry was `said`, with `text` as the assistant's last message. */
  function stop(text: string, { said = TASK, thread = "W", transcript = true } = {}) {
    const session = path.join(home, "session.jsonl"), when = new Date(Date.now() - 60_000).toISOString();
    fs.writeFileSync(session, JSON.stringify({ type: "user", timestamp: when, message: { content: said } }) + "\n");
    const payload: Record<string, unknown> = { last_assistant_message: text, stop_hook_active: false };
    if (transcript) payload.transcript_path = session;
    return run(["bun", path.join(import.meta.dir, "hook.ts"), "stop"], thread, JSON.stringify(payload));
  }
  function check(agent: string, text: string, { said = TASK, thread = "BOSS", transcript = true } = {}) {
    const session = path.join(home, "session.jsonl"), when = new Date(Date.now() - 60_000).toISOString();
    fs.writeFileSync(session, JSON.stringify({ type: "user", timestamp: when, message: { content: said } }) + "\n");
    const payload: Record<string, unknown> = { last_assistant_message: text, stop_hook_active: false };
    if (transcript) payload.transcript_path = session;
    const done = Bun.spawnSync(["bun", path.join(import.meta.dir, "check.ts"), agent], {
      env: { ...process.env, DECISIONS_HOME: home, T3CODE_THREAD_ID: thread }, stdin: Buffer.from(JSON.stringify(payload)),
    });
    expect(done.stderr.toString()).toBe("");
    return JSON.parse(done.stdout.toString()) as { problems: string[]; note?: string };
  }

  test("a worker's formatted message opens a card linked to its thread, and no stop", () => {
    const result = stop(card());
    expect([result.code, result.err]).toEqual([0, ""]);
    const cards = store.read().decisions;
    expect(cards).toHaveLength(1);
    const d = cards[0]!;
    expect(d.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(d).toMatchObject({
      agent: "main", task: "job", question: "Which layout should the page use?", why: "Sayfa hazır ve testler geçiyor.",
      options: [{ label: "Grid" }, { label: "List" }], asker: { runtime: "t3code", address: { thread: "W" } },
    });
    expect(d.recommended).toBe(d.options[0]!.id);
    expect(stateOf(d)).toBe("open");
    // The worker that asked can withdraw it.
    expect(run(["bun", path.join(import.meta.dir, "cli.ts"), "withdraw", d.id, "--reason", "no longer needed"], "W").code).toBe(0);
    expect(stateOf(store.get(d.id))).toBe("withdrawn");
  });

  test("the answer reaches the worker whose thread is the asker", async () => {
    stop(card());
    const d = store.read().decisions[0]!;
    expect(store.askedByOther(d)).toEqual(at("W"));
    const sent: { thread?: string; text: string }[] = [];
    const fake: Orchestrator = { name: "t3code", whereAmI: () => null, presence: async () => "free", send: async (address, text) => { sent.push({ thread: address.thread, text }); } };
    store.answer(d.id, d.recommended, "grid olsun", "screen");
    await new Courier(store, [fake]).round(Date.now() + 61_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.thread).toBe("W");
    expect(sent[0]!.text).toContain('Grid: "grid olsun"');
  });

  test("a malformed format opens nothing and the existing hint remains", () => {
    const bad = "Sayfa hazır.\n\n**Metne AP Precalculus eklensin mi?**\n\n1. Evet (recommended)\n2. Hayır (recommended)";
    const result = stop(bad);
    expect(store.read().decisions).toHaveLength(0);
    expect(result.code).toBe(2);
    expect(result.err).toContain("decisions ask");
  });

  test("no card while the user is chatting, for a peer's question, or without a session", () => {
    const tr = "Sayfa hazır.\n\n**Metne AP Precalculus eklensin mi?**\n\n1. Evet (recommended)\n2. Hayır";
    expect(stop(tr, { said: "bakar mısın" }).code).toBe(0); // live conversation: today's no stop
    expect(store.read().decisions).toHaveLength(0);
    expect(stop(tr, { said: '[T3 Code: the agent in T3 thread "PEER" sent this message, not the user.] merge?' }).code).toBe(0);
    expect(store.read().decisions).toHaveLength(0);
    expect(stop(tr, { transcript: false }).code).toBe(0);
    expect(store.read().decisions).toHaveLength(0);
  });

  test("running the stop hook twice opens one card", () => {
    const first = stop(card()), id = store.read().decisions[0]!.id;
    const second = stop(card());
    expect([first.code, second.code]).toEqual([0, 0]);
    expect(store.read().decisions.map((d) => d.id)).toEqual([id]);
  });

  test("the same question from the same asker is one card, and an old id is never reused", () => {
    const input = { agent: "main", task: "job", asker: at("W"), text: card() };
    const first = openMessageCard(store, input)!;
    expect(openMessageCard(store, { ...input, text: card("which layout should the page use?") })!.id).toBe(first.id);
    expect(openMessageCard(store, { ...input, asker: at("W2") })!.id).not.toBe(first.id); // another asker, another card
    expect(store.read().decisions).toHaveLength(2);
    store.withdraw(first.id, "x");
    expect(openMessageCard(store, input)!.id).toBe(`${first.id}-2`);
    expect(openMessageCard(store, { ...input, text: card("Labels?", "1. A\n2. A (recommended)") })!.options.map((o) => o.id)).toEqual(["a", "a-2"]);
  });

  test("a superagent's check opens a card, and a malformed one keeps the hint", () => {
    const ok = check("main", card());
    expect(ok.problems).toEqual([]);
    const cards = store.read().decisions;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      agent: "main", task: "main", question: "Which layout should the page use?",
      asker: { runtime: "t3code", address: { thread: "BOSS" } },
    });
    expect(check("main", card()).problems).toEqual([]);
    expect(store.read().decisions).toHaveLength(1);
  });

  test("a superagent gets no card from a bad format, a live conversation or no session", () => {
    const bad = "Sayfa hazır.\n\n**Metne AP Precalculus eklensin mi?**\n\n1. Evet (recommended)\n2. Hayır (recommended)";
    expect(check("main", bad).problems.some((p) => p.includes("has no card"))).toBe(true);
    expect(store.read().decisions).toHaveLength(0);
    const tr = "Sayfa hazır.\n\n**Metne AP Precalculus eklensin mi?**\n\n1. Evet (recommended)\n2. Hayır";
    expect(check("main", tr, { said: "bakar mısın" }).problems.some((p) => p.includes("has no card"))).toBe(false);
    expect(store.read().decisions).toHaveLength(0);
    expect(check("main", tr, { transcript: false }).problems.some((p) => p.includes("has no card"))).toBe(false);
    expect(store.read().decisions).toHaveLength(0);
  });
});
