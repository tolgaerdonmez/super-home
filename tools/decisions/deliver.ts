// Brings what the user decided to whoever asked. The record is written first; this only carries the news.
import type { Address, Presence, Orchestrator } from "../../orchestrators/orchestrator.ts";
import { type Asker, type Decision, notesOf, owesReply, pickText, stateOf, type Store, unheard } from "./store.ts";
import { drawSpots, markedFiles } from "./spots.ts";

/** Time to take an answer back, and to give several before the agent wakes up. */
const SETTLE = 60_000, SHORT = 5_000;
/** While more cards of the same agent wait, the user is probably still going through them: quiet this long, or this late at most. */
const QUIET = 180_000, LATEST = 600_000;
export type Hold = "busy" | "asking" | "unreachable" | "nobody";
type Target = { to: Asker; boss: boolean; instead: boolean; presence: Presence };

export const sameAddress = (a?: Asker | null, b?: Asker | null) =>
  Boolean(a && b) && a!.runtime === b!.runtime && JSON.stringify(a!.address) === JSON.stringify(b!.address);

const workflowNews = (d: Decision) => Boolean(d.answer && !d.applied && !d.withdrawn && !d.dismissed && d.answer.when > (d.heard?.until ?? ""));
export function signalOf(d: Decision): string {
  const answer = d.answer!;
  return JSON.stringify({
    id: d.id,
    option: answer.option ?? null,
    words: answer.words ?? "",
    notes: answer.notes ?? {},
    picks: answer.picks ?? {},
    spots: (answer.spots ?? []).map(({ picture, x, y, text }) => ({ picture, x, y, text })),
    when: answer.when,
  });
}

type News = { d: Decision; at: string };
/** When the news for one agent goes. All of it goes at once, because answers given one after the other often belong together. */
function goesAt(items: News[], more: boolean): number {
  const settled = Math.max(...items.map((n) => dueAt(n.d, n.at)));
  if (!more || !items.every((n) => n.d.answer?.via === "screen" && n.d.answer.when === n.at && !n.d.urgent)) return settled;
  const times = items.map((n) => Date.parse(n.at));
  return Math.max(settled, Math.min(Math.max(...times) + QUIET, Math.min(...times) + LATEST));
}
/** Whether more cards of whoever gets this one still wait. */
const waits = (store: Store, decisions: Decision[], to: Asker) => decisions.some((d) => stateOf(d) === "open" && sameAddress(store.askedByOther(d) ?? store.boss(d.agent), to));

/** How many seconds until each piece of news goes, if its agent is free then. A new answer to the same agent moves it. */
export function secondsLeft(store: Store, decisions: Decision[], now = Date.now()): Record<string, number> {
  const groups = new Map<string, { to: Asker; items: News[] }>();
  for (const d of decisions) {
    const at = unheard(d), to = at && (store.askedByOther(d) ?? store.boss(d.agent));
    if (!at || !to) continue;
    if (to.runtime === "t3workflow" && !workflowNews(d)) continue;
    const key = JSON.stringify(to);
    if (!groups.has(key)) groups.set(key, { to, items: [] });
    groups.get(key)!.items.push({ d, at });
  }
  return Object.fromEntries([...groups.values()].flatMap(({ to, items }) => {
    const left = Math.max(0, Math.round((goesAt(items, waits(store, decisions, to)) - now) / 1000));
    return items.map((n) => [n.d.id, left]);
  }));
}

/** The address of the agent that runs this command. */
export function here(orchestrators: Orchestrator[], env = process.env): Asker | null {
  for (const r of orchestrators) {
    const address: Address | null = r.whereAmI(env);
    if (address) return { runtime: r.name, address };
  }
  return null;
}

const dueAt = (d: Decision, at: string) => Date.parse(at) + (d.answer?.via === "screen" && d.answer.when === at ? SETTLE : SHORT);

export class Courier {
  /** Why a decision has not reached anyone yet. */
  readonly holds = new Map<string, Hold>();
  private busy = false;
  constructor(readonly store: Store, readonly runtimes: Orchestrator[]) {}

  private runtime(name: string) {
    const found = this.runtimes.find((r) => r.name === name);
    if (!found) throw new Error(`no runtime '${name}'`);
    return found;
  }

  /** Whoever asked. When they are gone, the superagent the decision belongs to. */
  private async target(d: Decision, ask: (a: Asker) => Promise<Presence>): Promise<Target | null> {
    const boss = this.store.boss(d.agent);
    const other = this.store.askedByOther(d);
    if (other) {
      const presence = await ask(other);
      if (other.runtime === "t3workflow" || presence !== "closed") return { to: other, boss: false, instead: false, presence };
    }
    if (!boss) return null;
    const presence = await ask(boss);
    return presence === "closed" ? null : { to: boss, boss: true, instead: Boolean(other), presence };
  }

  /** Sends everything whose time has come, one message per agent. With `only`, just that decision, at once. */
  async round(now = Date.now(), only?: string) {
    if (this.busy) return;
    this.busy = true;
    try {
      const { decisions } = this.store.read();
      const news = decisions.map((d) => ({ d, at: unheard(d)! })).filter((n) => n.at && (!only || n.d.id === only));
      for (const id of this.holds.keys()) if (!news.some((n) => n.d.id === id)) this.holds.delete(id);
      if (!news.some((n) => only || now >= dueAt(n.d, n.at))) return;
      const seen = new Map<string, Promise<Presence>>();
      const ask = (a: Asker) => {
        const key = JSON.stringify(a);
        if (!seen.has(key)) seen.set(key, (async () => this.runtime(a.runtime).presence(a.address))());
        return seen.get(key)!;
      };
      const groups = new Map<string, { target: Target; items: typeof news }>();
      for (const n of news) {
        try {
          const target = await this.target(n.d, ask);
          if (!target) { this.holds.set(n.d.id, "nobody"); continue; }
          if (target.to.runtime === "t3workflow" && !workflowNews(n.d)) continue;
          const key = JSON.stringify(target.to);
          if (!groups.has(key)) groups.set(key, { target, items: [] });
          groups.get(key)!.items.push(n);
        } catch (error) { this.fail(n.d, error); }
      }
      for (const { target, items } of groups.values()) {
        if (!only && now < goesAt(items, waits(this.store, decisions, target.to))) continue;
        if (target.presence !== "free") { for (const n of items) this.holds.set(n.d.id, target.presence as Hold); continue; }
        if (target.to.runtime === "t3workflow") {
          for (const n of items) {
            const d = this.store.get(n.d.id);
            if (!workflowNews(d)) continue;
            try {
              await this.runtime(target.to.runtime).send(target.to.address, signalOf(d));
            } catch (error) { this.fail(d, error); continue; }
            this.store.heard(d.id, d.answer!.when, false, d.answer!.when);
            this.holds.delete(d.id);
          }
          continue;
        }
        // The user may have taken an answer back while the agent was looked up.
        const still = items.filter((n) => unheard(this.store.get(n.d.id)) === n.at);
        if (!still.length) continue;
        try {
          // Drawn when the answer was given; if not, now. The answer goes without the picture rather than not at all.
          await Promise.all(still.map((n) => drawSpots(this.store.home, n.d).catch((error) => console.error(`${n.d.id}: ${error.message}`))));
          await this.runtime(target.to.runtime).send(target.to.address, message(still.map((n) => n.d), target.instead, this.store.home));
        } catch (error) { for (const n of still) this.fail(n.d, error); continue; }
        for (const n of still) { this.store.heard(n.d.id, n.at, target.boss, n.d.answer?.when); this.holds.delete(n.d.id); }
      }
    } finally { this.busy = false; }
  }

  private fail(d: Decision, error: unknown) {
    if (this.holds.get(d.id) !== "unreachable") console.error(`${new Date().toISOString()} ${d.id} not delivered: ${(error as Error).message}`);
    this.holds.set(d.id, "unreachable");
  }
}

export function message(decisions: Decision[], instead: boolean, home: string): string {
  const run = "decisions";
  const lines = decisions.map((d) => {
    const notes = notesOf(d);
    const head = [`- ${d.id} (${d.agent}): "${d.question}"`,
      ...(notes.length ? [`  ÖNCE OKU, ${notes.length} not yazdı. Seçim tek başına cevap değil, notlar onu değiştirebilir:`, ...notes.map((n) => `  * ${n.replaceAll("\n", "\n    ")}`)] : []),
      ...markedFiles(home, d).map((file) => `  Noktaların numarasıyla işaretlendiği resim, aç ve bak: ${file}`)].join("\n");
    const answer = pickText(d) || "seçim yapmadı, yalnızca not yazdı";
    if (d.answer && d.step && !d.answer.option) return `${head}\n  Cevabı: ${answer}\n  Yaptıysa: ${run} apply ${d.id} --result "<ne oldu>". Bir güne söz verdiyse: ${run} later ${d.id} --until <YYYY-AA-GG>`;
    if (d.answer) return `${head}\n  Cevabı: ${answer}\n  ${notes.length ? "Notlarıyla birlikte gereğini yap" : "Gereğini yap"}, sonra: ${run} apply ${d.id} --result "<ne yaptın>"`;
    if (owesReply(d)) return `${head}\n  Sana yazdı: "${d.thread!.at(-1)!.text}"\n  Karar hâlâ açık. Cevapla: ${run} say ${d.id} "<cevabın>"`;
    return `${head}\n  Cevabını geri aldı. Buna göre bir şey yapma; yeni cevabı gelince haber veririm.`;
  });
  return [
    "[Karar kutusu] Kullanıcıdan haber var.",
    ...(instead ? ["Soran worker artık açık değil, bu yüzden sana geldi: işi sen sürdür."] : []),
    "", ...lines, "", `Kaydın kendisi: ${run} show <id>. \`decisions\` komutu yoksa yerine: bun ${home}/tools/decisions/cli.ts`,
  ].join("\n");
}
