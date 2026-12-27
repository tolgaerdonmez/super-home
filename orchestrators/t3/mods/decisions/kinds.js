// What this mod can show. A card with anything else isn't shown in half: it says where to open it.
// The check in test/mods.spec.ts compares these lists with what an inbox can hold.
const text = ["id", "question", "why", "agent", "worker", "wording", "progress", "changed", "due", "recommended"];
export const KNOWN = {
  card: ["html", ...text, "step", "talk", "urgent", "options", "review", "images", "files", "thread"],
  option: ["id", "label", "detail", "image", "html"],
  item: ["id", "question", "options", "recommended", "html"],
  line: ["from", "text", "when"],
};
const holds = (value) => value !== null && value !== undefined && value !== false && value !== 0 && value !== "" && !(Array.isArray(value) && value.length === 0);
const strange = (thing, known) => Object.keys(thing).filter((key) => holds(thing[key]) && !known.includes(key));
/** Names what a card holds that nothing here can show. */
export const unknownIn = (d) => [
  ...strange(d, KNOWN.card),
  ...[...(d.options ?? []), ...(d.review ?? []).flatMap((item) => item.options ?? [])].flatMap((option) => strange(option, KNOWN.option)),
  ...(d.review ?? []).flatMap((item) => strange(item, KNOWN.item)), ...(d.thread ?? []).flatMap((line) => strange(line, KNOWN.line)),
];
