// Finds what an agent asks the user for in the last message of its turn, and whether that has a card.
// Patterns, not understanding: it misses unusual wording, so the rule in AGENT.md stays.
import type { Decision } from "./store.ts";

// \b does not know Turkish letters.
const word = (pattern: string, flags = "iu") => new RegExp(`(?<!\\p{L})(?:${pattern})(?!\\p{L})`, flags);
/** Turkish and English, because those are the languages the agents write to the user in. */
const ASKS = [
  /(?<!\p{L})(senden|sizden)(?!\p{L})[^.\n]{0,60}(bekl|gerek|lazım|cevap|karar|seçim|tek adım)/iu,
  /(?<!\p{L})\p{L}*(yaz|de|bas|seç|gir|söyle|gönder|imzala|aç|çalıştır|sil|onayla|kapat|bak|ver)(man|men)(ız|iz)?(?!\p{L})[^.\n]{0,12}(yeter|gerek|lazım)/iu,
  // A word to write back: **"aç"** yaz
  /(["“]|\*\*)[^"”“*\n]{2,20}(["”]|\*\*)[*"”]*\s+(yaz|de|dersen|yazarsan|yazman|demen)(?!\p{L})/iu,
  /\p{L}+(eyim|ayım|elim|alım|sin|sın|sun|sün) m[ıiuü](?!\p{L})[^.\n]*\?/iu,
  /(?<!\p{L})(cevabını|cevabınızı|onayını|kararını)(?!\p{L})[^.\n]{0,12}bekl(?!emeden)/iu,
  word("I (still |just |only )?need (your|you )[^.\\n]*"),
  /still open for you|decisions? for you|answers? I still need|please sign in|what you need to do|(^|still |I'm |I am )waiting (on|for) your/iu,
];
const NOTHING = /[^.\n!?]*(?<!\p{L})(senden|sizden)(?!\p{L})[^.\n]{0,40}(gerekmiyor|gerekmez|beklemiyorum|kalmadı)[^.\n]*|[^.\n]*(nothing for you|nothing (is )?needed from you|you don't need)[^.\n]*|[^.\n]*(mana|mene) gerek yok[^.\n]*/giu;
/** Somebody else owes the answer: "Ali'den cevabını bekliyoruz". */
const FROM_OTHERS = /(?<!\p{L})(?!senden|sizden|bunlardan|önceden|sonradan|birden|yeniden|hemen)\p{L}+(ndan|nden|'dan|'den|'tan|'ten)(?!\p{L})[^.\n]*bekl/iu;
/** "Cengiz'in onayını bekliyor" */
const OF_OTHERS = /\p{Lu}\p{L}+['’]n?[ıiuü]n(?!\p{L})[^.\n]{0,30}(cevabını|onayını|kararını)(?!\p{L})/u;
const POINTS_TO_CARD = /karar (kutu|sayfa)|(?<!\p{L})kart(ı|ın|ta|a|lar|ında|ını)?(?!\p{L})|decision (inbox|page)|(?<!\p{L})cards?(?!\p{L})|your inbox/iu;

const plain = (text: string) => text
  .replace(/```[\s\S]*?```/g, "").replace(/^\s*>.*$/gm, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\]\([^)]*\)/g, "]");

export type Ask = { sentence: string; /** With its neighbours, for "I need your pick:". */ around: string };
/** The sentences that ask the user for something. */
export function asks(text: string): Ask[] {
  const all = plain(text).replace(NOTHING, "").split(/(?<=[.!?:])\**\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  return all.flatMap((s, i) => (ASKS.some((a) => a.test(s)) && !FROM_OTHERS.test(s) && !OF_OTHERS.test(s) ? [{ sentence: s, around: all.slice(Math.max(0, i - 1), i + 3).join(" ") }] : []));
}

/** Word beginnings: Turkish changes the ends. */
const cut = (w: string) => w.slice(0, 5);
const COMMON = new Set(("için sonra önce senin senden bana beni bunu buna şimdi yalnızca olarak kadar daha değil bile hangi nasıl neden bütün hepsi yeterli gerekiyor lazım yazman demen bekliyorum bekliyoruz bekleyen "
  + "cevap karar tamam still need your answer pick take want when which what this that with from have will only just into them they their question open mine evet hayır olsun kalsın yapayım başka bugün yarın "
  + "waiting last message change changes screen screens running agent agents yeni şey hazır bitince mac'in başındayken").split(" ").map(cut));
export const stems = (text: string) => new Set((text.toLocaleLowerCase("tr").match(/\p{L}{4,}/gu) ?? []).map(cut).filter((w) => !COMMON.has(w)));
const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

/** The open card an ask most likely belongs to. */
export function cardFor(ask: Ask, cards: Decision[]): Decision | undefined {
  const words = cards.map((d) => stems([d.id.replaceAll("-", " "), d.question, ...(d.step ? [] : d.options.map((o) => o.label))].join(" ")));
  const best = (text: string, least: number) => {
    const said = stems(text), counts = words.map((w) => shared(w, said)), most = Math.max(0, ...counts);
    return most >= least ? cards[counts.indexOf(most)] : undefined;
  };
  // "I need your pick:" says nothing itself; its neighbours do.
  return best(ask.sentence, 1) ?? best(ask.around, stems(ask.sentence).size ? 2 : 1);
}

export type Turn = { text: string; /** The user started it or wrote during it: a live conversation. */ live: boolean };
export type Verdict = { missing?: Ask; named?: Decision };
/** `asked`: cards made or changed in this turn. `open`: what waits for the user now. `told`: asks the agent was stopped for already. */
export function unasked(turn: Turn, asked: number, open: Decision[], told: string[] = []): Verdict {
  if (turn.live || asked) return {};
  const found = asks(turn.text);
  if (!found.length || POINTS_TO_CARD.test(plain(turn.text)) || open.some((d) => turn.text.includes(d.id))) return {};
  const old = (a: Ask) => told.some((t) => { const x = stems(t), y = stems(a.around); return t === a.around || shared(x, y) >= Math.max(1, Math.min(x.size, y.size) / 3); });
  const missing = found.find((a) => !cardFor(a, open) && !old(a));
  if (missing) return { missing };
  const named = found.map((a) => cardFor(a, open)).find(Boolean);
  return named ? { named } : {};
}
