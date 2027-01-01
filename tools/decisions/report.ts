// The list of the user's choices in a worker's report. The same rule as `unreported` in hooks/home.py, which holds back
// the closing of a worker; this one tells the worker itself while it can still answer.
export const CHOSEN = "Chosen for the user";

/** What is missing in the list, with what to do, or null. `cards`: the ids of all decisions. */
export function unreported(report: string, cards: string[]): string | null {
  let section: string[] | null = null, level = 0;
  for (const line of report.split("\n")) {
    const heading = line.match(/^(#+)\s*(.*)/);
    if (heading && !section && heading[2]!.toLowerCase().includes(CHOSEN.toLowerCase())) { section = []; level = heading[1]!.length; }
    else if (heading && section && heading[1]!.length <= level) break;
    else section?.push(line);
  }
  const how = `One line per choice you made that was the user's: what you chose, one realistic alternative, whether you doubt it, and its card's id. Not on a card yet: ask, a card each for the big or independent ones, one \`decisions ask --review\` for small ones that belong together. If there were none: "None: <why>".`;
  if (!section) return `it has no section "## ${CHOSEN}". ${how}`;
  const items = section.filter((l) => /^([-*]|\d+[.)])\s/.test(l));
  if (!items.length) {
    const none = section.join(" ").match(/\bnone\b\W*(.*)/i);
    return none && none[1]!.trim().length >= 15 ? null : `the section "${CHOSEN}" is empty. ${how}`;
  }
  const named = (l: string) => cards.some((id) => new RegExp(`(?<![\\w-])${id}(?![\\w-])`).test(l)) || /\btold\b.*\d/i.test(l);
  const open = items.filter((l) => !named(l));
  return open.length ? `the user never saw these choices: ${open.slice(0, 5).map((l) => l.slice(0, 100)).join(" | ")}. Ask them (\`decisions ask\`; \`--review\` for small ones that belong together) and write its id into each line, or "told <when>".` : null;
}
