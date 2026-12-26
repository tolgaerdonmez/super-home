// The Claude login ends on a fixed date, and using it does not move that date. Without a new login every agent stops, and
// only the user can log in. So the page's server, which does not need Claude, makes the card.
import { stateOf, STEP, type Store, today } from "../store.ts";

const DAY = 864e5, OWNER = "main", ID = "claude-login";
const command = Bun.which("claude", { PATH: `${process.env.PATH ?? ""}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin` }) ?? "claude";

/** When the login ends, or null when nobody is logged in or the answer is not understood. */
export async function loginEnds(): Promise<number | null> {
  try {
    const run = Bun.spawn([command, "auth", "status"], { stdout: "pipe", stderr: "ignore", stdin: "ignore", timeout: 20_000 });
    const at = Date.parse((await new Response(run.stdout).json() as { loginExpiresAt?: string }).loginExpiresAt ?? "");
    return Number.isNaN(at) ? null : at;
  } catch { return null; }
}

/** One card per login, a day before it ends. Goes away by itself after a new login. */
export function checkLogin(store: Store, ends: number | null, now = Date.now()) {
  if (ends !== null) store.locked(() => check(store, ends, now));
}

function check(store: Store, ends: number, now: number) {
  const cards = store.read().decisions.filter((d) => d.id === ID || d.id.startsWith(`${ID}-`));
  if (ends - now > DAY) {
    for (const d of cards) if (["open", "later"].includes(stateOf(d))) store.withdraw(d.id, `New login, valid until ${today(new Date(ends))}`);
    return;
  }
  // Whoever asked about this login first, a machine or an agent: once is enough.
  if (cards.some((d) => !["withdrawn", "dismissed"].includes(stateOf(d)) && d.asked >= today(new Date(ends - 2 * DAY)))) return;
  const at = new Date(ends), when = `${at.toLocaleDateString("tr", { day: "numeric", month: "long" })} ${at.toLocaleTimeString("tr", { hour: "2-digit", minute: "2-digit" })}`;
  store.ask({
    id: `${ID}-${today(at)}`, agent: OWNER, task: ID, machine: true, step: true, urgent: true, due: today(at), asked: today(new Date(now)),
    question: `Claude girişini yenile (bitiş: ${when})`,
    why: "Yenilenmezse bütün agent'lar durur; kullanmak süreyi uzatmıyor. Mac'in başındayken Terminal'de claude auth login komutunu çalıştır ve tarayıcıda onayla. Pencereyi senin için açmamı istersen aşağıya 'aç' yaz. Giriş yenilenince bu kart kendiliğinden kapanır.",
    options: STEP, recommended: null,
  });
}
