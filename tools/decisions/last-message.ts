// Whether the last message of a turn asks the user for something that has no card. For the stop hooks of superagents
// (check.ts) and workers (hook.ts).
import fs from "node:fs";
import path from "node:path";
import { asks, unasked, type Verdict } from "./spoken.ts";
import { type Decision, stateOf, type Store } from "./store.ts";
import type { Turn } from "./turn.ts";

/** What an agent was stopped for before, so that one thing stops it once. `who`: a superagent's name or a thread. */
export class Told {
  private readonly file: string;
  constructor(store: Store) { this.file = path.join(store.home, "tmp", "decisions-told.json"); }
  private all(): { agent: string; ask: string; when: number }[] {
    try { return JSON.parse(fs.readFileSync(this.file, "utf8")).filter((t: { when: number }) => Date.now() - t.when < 2 * 864e5); } catch { return []; }
  }
  of(who: string) { return this.all().filter((t) => t.agent === who).map((t) => t.ask); }
  add(who: string, ...asks: string[]) {
    if (!asks.length) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // Many workers write here: never leave half a file.
    const temp = `${this.file}.${process.pid}`;
    fs.writeFileSync(temp, JSON.stringify([...this.all(), ...asks.map((ask) => ({ agent: who, ask, when: Date.now() }))].slice(-200)));
    fs.renameSync(temp, this.file);
  }
}

/** `cards`: those the ask may belong to. Remembers what it finds. */
export function askedOnlyHere(store: Store, who: string, text: unknown, turn: Turn | null, cards: Decision[]): Verdict {
  if (typeof text !== "string" || !turn || !asks(text).length) return {};
  const waiting = cards.filter((d) => ["open", "later"].includes(stateOf(d)));
  const changed = waiting.filter((d) => fs.statSync(path.join(store.home, "agents", d.agent, "decisions", `${d.id}.json`)).mtimeMs >= turn.start).length;
  const told = new Told(store), verdict = unasked({ text, live: turn.live }, changed, waiting, told.of(who));
  if (verdict.missing) told.add(who, verdict.missing.around);
  return verdict;
}
