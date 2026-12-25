// A last message can become a card by itself, without understanding: only the exact form counts.
// A bold question ending in `?`, the paragraph above it as `why`, and 2 to 4 numbered options with exactly one
// marked `(recommended)` or `(önerilen)`.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sameAddress } from "./deliver.ts";
import { type Asker, type Decision, LIMITS, Refused, stateOf, Store, today } from "./store.ts";

export type ParsedCard = { question: string; why: string; options: { label: string; recommended: boolean }[] };

const RECOMMENDED = /\s*\((recommended|önerilen)\)\s*$/iu;
const BOLD_QUESTION = /^\*\*([^*]+)\*\*$/;
const NUMBERED = /^([1-9]\d*)\.\s+(.+)$/;

/** The card a message ends in, or null when its ending is not exactly the format or breaks the inbox limits. */
export function messageCard(text: unknown): ParsedCard | null {
  if (typeof text !== "string") return null;
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t]+$/, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (!lines.length) return null;

  // The message must end in the numbered options, one after another.
  let at = lines.length - 1;
  const numbered: string[] = [];
  while (at >= 0) {
    const line = lines[at] ?? "";
    if (!NUMBERED.test(line)) break;
    numbered.unshift(line);
    at--;
  }
  if (numbered.length < 2 || numbered.length > 4) return null;
  const options: ParsedCard["options"] = [];
  for (let n = 0; n < numbered.length; n++) {
    const match = numbered[n]!.match(NUMBERED)!;
    if (Number(match[1]) !== n + 1) return null;
    let label = match[2]!.trim();
    const mark = label.match(RECOMMENDED);
    if (mark) label = label.slice(0, mark.index!).trim();
    if (!label || label.length > LIMITS.label) return null;
    options.push({ label, recommended: Boolean(mark) });
  }
  if (options.filter((o) => o.recommended).length !== 1) return null;

  // One blank line at most may stand between the question and the list.
  if (at >= 0 && lines[at] === "") at--;
  if (at < 0) return null;
  const bold = (lines[at] ?? "").match(BOLD_QUESTION);
  if (!bold) return null;
  const question = bold[1]!.trim();
  if (!question.endsWith("?") || question === "?" || question.length > LIMITS.question) return null;

  // A blank line, then the paragraph directly above the question is the reason.
  at--;
  if (at < 0 || lines[at] !== "") return null;
  while (at >= 0 && lines[at] === "") at--;
  const paragraph: string[] = [];
  while (at >= 0 && lines[at] !== "") {
    paragraph.unshift(lines[at]!.trim());
    at--;
  }
  const why = paragraph.filter(Boolean).join(" ").trim();
  if (!why || why.length > LIMITS.why) return null;
  return { question, why, options };
}

const TURKISH: Record<string, string> = {
  ç: "c", Ç: "c", ğ: "g", Ğ: "g", ı: "i", İ: "i", I: "i", ö: "o", Ö: "o", ş: "s", Ş: "s", ü: "u", Ü: "u",
};

/** Lowercase words joined with '-', readable and valid as an id. */
export function slug(text: string, most = 32, fallback = "option"): string {
  const ascii = [...text].map((ch) => TURKISH[ch] ?? ch).join("").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const full = ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return full.slice(0, most).replace(/-+$/g, "") || fallback;
}

const normalize = (question: string) => question.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");

function optionIds(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((label, i) => {
    const base = slug(label, 30, `option-${i + 1}`), id = (n: number) => `${base}${n > 1 ? `-${n}` : ""}`;
    let n = 1;
    while (used.has(id(n))) n++;
    used.add(id(n));
    return id(n);
  });
}

function cardId(store: Store, asker: Asker | null, question: string): string {
  const hash = createHash("sha256").update(`${asker ? JSON.stringify(asker) : ""}\n${normalize(question)}`).digest("hex").slice(0, 8);
  const words = slug(question, 40, "card").split("-").slice(0, 6).join("-") || "card";
  const base = `${words}-${hash}`;
  const taken = (id: string) => store.agents().some((agent) => fs.existsSync(path.join(store.home, "agents", agent, "decisions", `${id}.json`)));
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}

/** The backlog task a card from this thread belongs to: a worker's own task, or the superagent's name. */
export function cardTask(store: Store, agent: string, thread = process.env.T3CODE_THREAD_ID): string {
  const role = store.threadRole(thread);
  if (!role.workerOf) return agent;
  return store.taskOf(role.workerOf, thread ?? "") ?? role.work?.split(":")[0]?.trim() ?? role.workerOf;
}

/** Opens a card from a message that ends in the format, or returns the open card it already has. Null otherwise. */
export function openMessageCard(store: Store, input: { agent: string; task: string; asker: Asker | null; text: unknown }): Decision | null {
  const parsed = messageCard(input.text);
  if (!parsed) return null;
  const { agent, asker } = input;
  const waiting = (d: Decision) => ["open", "later"].includes(stateOf(d));
  const sameAsker = (d: Decision) => (asker ? sameAddress(d.asker, asker) : !d.asker && d.agent === agent);
  const existing = () => store.read().decisions.find((d) =>
    d.agent === agent && waiting(d) && sameAsker(d) && normalize(d.question) === normalize(parsed.question));
  const already = existing();
  if (already) return already;
  const ids = optionIds(parsed.options.map((o) => o.label));
  const d: Decision = {
    id: cardId(store, asker, parsed.question),
    agent, task: input.task,
    question: parsed.question, why: parsed.why,
    options: parsed.options.map((o, i) => ({ id: ids[i]!, label: o.label })),
    recommended: ids[parsed.options.findIndex((o) => o.recommended)]!,
    asked: today(),
    ...(asker ? { asker } : {}),
  };
  try {
    return store.ask(d);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return existing() ?? null;
  }
}
