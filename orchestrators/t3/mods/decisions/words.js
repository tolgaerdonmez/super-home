// The mod's own words, in T3 Code's language. What stands on a card stays as the agent wrote it.
const en = {
  locale: "en", inWindow: "Open in a window",
  waitingHere: "No decisions waiting.", gone: "This decision is no longer waiting.", answered: (stage) => `You answered this decision: ${stage}.`,
  lost: "The decision page can't be reached, trying again.", broken: (n) => `${n} decision ${n === 1 ? "file" : "files"} couldn't be read. Ask the superagent.`,
  all: "All", thisThread: "This thread", tomorrow: "Tomorrow", monday: "Monday", nextMonth: "Next month", otherDay: "Another day", ok: "OK",
  filters: "Filters", agentScope: "Superagent", status: "Status", when: "When", waiting: "Waiting", dated: "Dated", undated: "Undated",
  search: "Search decisions", searchHint: "Question, superagent, options…", clearSearch: "Clear search", clearFilters: "Clear filters",
  noMatches: "No decisions match these filters", noMatchesHint: "Try another filter or clear them.", showing: (n, m) => `${n} of ${m}`,
  stages: {
    soon: "will be passed on in a moment", told: "passed on", applied: "carried out", busy: "working right now, will get it when done",
    asking: "asked you something in the chat, will get this once you answer there", unreachable: "not passed on yet, will be tried again", nobody: "has no open thread, will see it when one opens",
  },
  settings: "Settings", showNew: "Show a new decision above the writing box", never: "Never", forSeconds: (n) => `For ${n} seconds`,
  fold: "Fold (Esc)", begun: "Not sent yet", replied: "Reply",
  undo: "Undo", urgent: "Urgent", postpone: "Postpone", postponed: (day) => `Postponed to ${day}`,
  justAnswered: "Just answered", waitingCount: (n) => `${n} ${n === 1 ? "decision" : "decisions"} waiting`,
  dismiss: "Dismiss", dismissTitle: "Close this card without sending anything", dismissConfirm: "Nothing is sent to the agent; the card closes.",
  dismissNote: "Optional note (stays with you)", dismissNoteLabel: "Closing note (optional, only on your Mac)", dismissCancel: "Cancel",
  onDay: "I'll do it on a day", onDayDetail: "The card comes back that day", promised: (day) => `You'll do it on ${day}, the card comes back then`,
  again: (why) => `Asked again, because: ${why}`, picture: (n) => `Picture ${n} of this decision`, noPicture: "The picture couldn't be opened", enlarge: "Show large (Z)",
  recommended: "Recommended", pressAgain: "Press again to send", replyHere: "The reply appears here.",
  note: "Add a note or write another answer", write: "Write your answer", ask: "Ask", askHint: "Send as a question, the decision stays open",
  send: "Send the decision", sendHint: "Send (⌘↵)",
  addNote: "Add a note", yourNote: "Your note", noNote: "No note", noteHere: "Your note", noteFor: (about) => `Note: ${about}`, notes: (n) => `${n} ${n === 1 ? "note" : "notes"}`,
  allAsIs: "All as chosen", sendChanges: (n, notes) => `Send with ${[n && `${n} ${n === 1 ? "change" : "changes"}`, notes && en.notes(notes)].filter(Boolean).join(" and ")}`, changed: "changed", changes: (n) => `${n} ${n === 1 ? "choice" : "choices"} changed, the rest as chosen`,
  openThread: (name) => `Open the thread: ${name}`, threadGone: "This thread can't be opened any more.",
  notTaken: "Not sent: T3 Code can't reach its mods. Try again.",
  copy: "Copy", copied: "Copied", notOpened: "This address couldn't be opened from here:",
  newKind: "This card holds something this mod doesn't know yet, so it isn't shown in half.", openPage: "Open it on the decision page",
  deck: {
    skip: "Skip", send: "Send", sendRecommended: "Send the recommended", own: "Your own answer", choose: "Choose an answer", before: "Back", skipped: "Skipped, nothing was sent.", goes: (seconds) => (seconds > 90 ? `goes out in ${Math.ceil(seconds / 60)} minutes` : `goes out in ${seconds} ${seconds === 1 ? "second" : "seconds"}`),
    waiting: (n) => `${n} ${n === 1 ? "decision" : "decisions"} waiting`, list: "Show as a list", asCards: "One by one", leave: "Back", allDone: "All done",
    rest: (n) => `${n} skipped, still waiting`, again: (n) => (n === 1 ? "Look at it again" : `Look at the ${n} again`), answered: (n) => `${n} ${n === 1 ? "decision" : "decisions"} settled just now.`,
  },
  step: { done: "Done", "not-needed": "Not needed / already happened", wont: "Won't do it" },
  // What the decision page says when it can't save.
  errors: [
    ["Bu karar artık beklemiyor", "This decision is no longer waiting. It may have been answered elsewhere or withdrawn."], ["Bu soru az önce değişti", "This question has just changed. Read it again, then answer."],
    ["Geri alınamadı", "Can't be undone: the agent has already carried it out. Write to it in the chat."], ["Kaydedilemedi: ", "Not saved: "],
  ],
};
const tr = {
  locale: "tr", inWindow: "Pencerede aç",
  waitingHere: "Bekleyen karar yok.", gone: "Bu karar artık beklemiyor.", answered: (stage) => `Bu kararı cevapladın: ${stage}.`,
  lost: "Karar sayfasına ulaşılamıyor, yeniden deneniyor.", broken: (n) => `${n} karar dosyası okunamadı. Superagent'a sor.`,
  all: "Tümü", thisThread: "Bu sohbet", tomorrow: "Yarın", monday: "Pazartesi", nextMonth: "Gelecek ay", otherDay: "Başka gün", ok: "Tamam",
  filters: "Filtreler", agentScope: "Superagent", status: "Durum", when: "Zaman", waiting: "Bekleyen", dated: "Tarihi olanlar", undated: "Tarihi olmayanlar",
  search: "Kararlarda ara", searchHint: "Soru, superagent, seçenekler…", clearSearch: "Aramayı temizle", clearFilters: "Filtreleri temizle",
  noMatches: "Bu filtrelerle eşleşen karar yok", noMatchesHint: "Başka bir filtre dene ya da filtreleri temizle.", showing: (n, m) => `${m} içinden ${n}`,
  stages: {
    soon: "birazdan iletilecek", told: "iletildi", applied: "gereği yapıldı", busy: "şu an çalışıyor, işi bitince iletilecek",
    asking: "sohbette sana bir soru sordu, onu cevaplayınca iletilecek", unreachable: "henüz iletilemedi, yeniden denenecek", nobody: "açık bir thread'i yok, açılınca görecek",
  },
  settings: "Ayarlar", showNew: "Yeni karar yazı kutusunun üstünde açılsın", never: "Hiç", forSeconds: (n) => `${n} saniye`,
  fold: "Kapat (Esc)", begun: "Henüz göndermedin", replied: "Cevap geldi",
  undo: "Geri al", urgent: "Acil", postpone: "Ertele", postponed: (day) => `${day} gününe ertelendi`,
  justAnswered: "Az önce cevaplananlar", waitingCount: (n) => `${n} karar bekliyor`,
  dismiss: "Kapat", dismissTitle: "Bir şey göndermeden kartı kapat", dismissConfirm: "Agent'a bir şey gönderilmez; kart kapanır.",
  dismissNote: "İsteğe bağlı not (sende kalır)", dismissNoteLabel: "Kapatma notu (isteğe bağlı, yalnız sende kalır)", dismissCancel: "Vazgeç",
  onDay: "Şu gün yapacağım", onDayDetail: "Kart o gün geri gelir", promised: (day) => `${day} günü yapacaksın, kart o gün geri gelir`,
  again: (why) => `Yeniden soruluyor, çünkü: ${why}`, picture: (n) => `Karara ait resim ${n}`, noPicture: "Resim açılamadı", enlarge: "Büyüt (Z)",
  recommended: "Önerilen", pressAgain: "Göndermek için yeniden bas", replyHere: "Cevabı burada çıkar.",
  note: "Not ekle ya da başka bir cevap yaz", write: "Cevabını yaz", ask: "Sor", askHint: "Soru olarak gönder, karar açık kalır",
  send: "Kararı gönder", sendHint: "Gönder (⌘↵)",
  addNote: "Not ekle", yourNote: "Notun", noNote: "Vazgeç", noteHere: "Notun", noteFor: (about) => `Not: ${about}`, notes: (n) => `${n} not`,
  allAsIs: "Hepsi böyle olsun", sendChanges: (n, notes) => `${[n && `${n} değişiklik`, notes && `${notes} not`].filter(Boolean).join(" ve ")}${notes ? "la" : "le"} gönder`, changed: "değişti", changes: (n) => `${n} seçim değişti, gerisi böyle kalsın`,
  openThread: (name) => `${name}: sohbetini aç`, threadGone: "Bu sohbet artık açılamıyor.",
  notTaken: "Gönderilmedi: T3 Code eklentilerine ulaşamıyor. Yeniden dene.",
  copy: "Kopyala", copied: "Kopyalandı", notOpened: "Bu adres buradan açılamadı:",
  newKind: "Bu kartta eklentinin henüz tanımadığı bir şey var, yarım göstermemek için gösterilmiyor.", openPage: "Karar sayfasında aç",
  deck: {
    skip: "Atla", send: "Gönder", sendRecommended: "Önerileni gönder", own: "Kendi cevabın", choose: "Bir cevap seç", before: "Geri", skipped: "Atlandı, bir şey gönderilmedi.", goes: (seconds) => (seconds > 90 ? `${Math.ceil(seconds / 60)} dakika sonra iletilecek` : `${seconds} saniye sonra iletilecek`),
    waiting: (n) => `${n} karar bekliyor`, list: "Liste olarak göster", asCards: "Tek tek", leave: "Geri dön", allDone: "Hepsi bu kadar",
    rest: (n) => `${n} karar atlandı, hâlâ bekliyor`, again: (n) => (n === 1 ? "Yeniden bak" : `${n} tanesine yeniden bak`), answered: (n) => `Az önce ${n} karar tamamlandı.`,
  },
  step: {},
  errors: [["Not saved: the decision page", "Kaydedilemedi: karar sayfasına ulaşılamıyor."]],
};
/** T3 Code's language; an older host doesn't say it. */
let languageSource = () => globalThis.t3?.language ?? globalThis.navigator?.language;
export const setLanguageSource = (fn) => { languageSource = fn; };
export const wordsIn = (lang) => (/^tr\b/.test(lang ?? "") ? tr : en);
export const say = () => wordsIn(languageSource());
/** An error in the reader's words, as far as it is known. */
export function problemTextIn({ name, message = "" } = {}, lang) {
  const t = wordsIn(lang ?? languageSource());
  // A press the hub didn't take in time is never carried out later.
  if (name === "NotSentError") return t.notTaken;
  const [, now, start] = t.errors.map(([from, to]) => [from, to, message.startsWith(from)]).find(([, , fits]) => fits) ?? [];
  return !start ? message : now.endsWith(" ") ? now + message.slice(message.indexOf(": ") + 2) : now;
}
export const problemText = (e) => problemTextIn(e);
