// What a row shows, where, and how dense. The list draws it, the settings change it, the server part keeps it.
/** The looks an item can have, the first one is where it starts. */
export const ITEMS = {
  logo: [],  title: [], state: ["words", "dot"], time: [], harness: ["icon", "name"], device: ["icon", "name"],
  model: [], project: [], branch: [], count: [], waiting: [], space: [],
};
export const KINDS = { lead: ["title", "state", "time", "harness", "device", "model", "project", "branch", "count", "waiting"], worker: ["logo", "title", "state", "time", "harness", "device", "model", "project", "branch"] };
export const LINES = ["top", "middle", "bottom"], DENSITIES = ["compact", "normal", "roomy"];
export const DEFAULTS = {
  lead: { top: ["title", "space", "time"], middle: [], bottom: ["state:words", "space", "device:icon", "harness:icon"], density: "normal" },
  worker: { top: ["logo", "title", "time", "harness:icon"], middle: [], bottom: [], density: "normal" },
};
const parse = (token) => { const [id, look] = String(token).split(":"); return { id, look }; };
const ALL = (row) => LINES.flatMap((line) => row[line].map((token) => parse(token).id));
/** Before the title, wherever that is. */
const lead = (row, token) => { const line = LINES.find((one) => row[one].some((other) => parse(other).id === "title")); row[line].splice(row[line].findIndex((other) => parse(other).id === "title"), 0, token); };
/** A worker's state always shows: around the logo, or without one as a dot. `isOld`: saved before there were logos, so nobody left it out. */
function withState(row, isOld) {
  if (isOld && !ALL(row).includes("logo")) {
    const at = LINES.find((line) => row[line].includes("state:dot"));
    if (at) row[at][row[at].indexOf("state:dot")] = "logo"; else lead(row, "logo");
  }
  if (!ALL(row).some((id) => id === "logo" || id === "state")) lead(row, "state:dot");
  return row;
}
/** Whatever was saved, by an older version too: every item once and known, always a title, and a worker's state. */
export function clean(raw) {
  const kind = (name) => {
    const given = raw?.[name];
    if (typeof given !== "object" || given === null) return structuredClone(DEFAULTS[name]);
    const seen = new Set(), row = { density: DENSITIES.includes(given.density) ? given.density : "normal" };
    for (const line of LINES) row[line] = (Array.isArray(given[line]) ? given[line].slice(0, 30) : []).flatMap((token) => {
      const { id, look } = parse(token);
      if (id === "space") return ["space"];
      if (!KINDS[name].includes(id) || seen.has(id)) return [];
      seen.add(id);
      return [ITEMS[id].length > 0 ? `${id}:${ITEMS[id].includes(look) ? look : ITEMS[id][0]}` : id];
    });
    if (!seen.has("title")) row.top.unshift("title");
    return row;
  };
  return { lead: kind("lead"), worker: raw?.worker ? withState(kind("worker"), raw.logos !== true) : DEFAULTS.worker, logos: true };
}
export { parse };

/** The row with its hidden items, and one item moved to `at` of `line`. The title can't be hidden; a hidden space is gone. */
export const hiddenOf = (kind, row) => KINDS[kind].filter((id) => !LINES.some((line) => row[line].some((token) => parse(token).id === id)));
export function move(row, from, to, at, kind) {
  const token = from.line === "hidden" ? from.token : row[from.line][from.at];
  const { id } = parse(token), had = ALL(row);
  if (to === "hidden" && (id === "title" || (kind === "worker" && id === "state" && !had.includes("logo")))) return row;
  const next = { ...row, ...Object.fromEntries(LINES.map((line) => [line, from.line === line ? row[line].filter((_, n) => n !== from.at) : [...row[line]]])) };
  // Counted with the item still in its old place, as the reader sees it.
  if (to !== "hidden") next[to].splice(from.line === to && at > from.at ? at - 1 : at, 0, token);
  // The border around the logo is the state: with the logo it goes, and the dot stands there instead.
  if (id === "logo" && to === "hidden" && !had.includes("state")) next[from.line].splice(from.at, 0, "state:dot");
  if (id === "logo" && from.line === "hidden") for (const line of LINES) next[line] = next[line].filter((other) => other !== "state:dot");
  return next;
}
