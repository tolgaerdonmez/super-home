// Signs of code that came alive: one eye, two legs. Own drawings, MIT. No dependencies, runs in a page, a list file and Node.
const LINE = 'fill="none" stroke-linecap="round" stroke-linejoin="round"', INK = "#15151a";

/** d: the sign, w: its line, eye: where it looks from, legs: where they leave the body at height `sit`, arm: the shoulder. In a box of 56. */
export const MARKS = {
  and: { sign: "&", d: "M43 39 L21 18 C15 12 19 5.5 26 5.5 C34 5.5 36 13 29 18 L19 24.5 C11 30 13 40 23 40 C33 40 40 33 42 25", w: 9, eye: [26, 13], legs: [20, 31], arm: [42, 25], sit: 40 },
  star: { sign: "*", d: "M28 7 V27 L14 37 M28 27 L42 37 M12 15 L28 24 L44 15", w: 10.5, eye: [28, 23], legs: [15, 41], arm: [43, 15], sit: 37 },
  ask: { sign: "?", d: "M14 17 C14 8 20 6 28 6 C37 6 43 11 43 18 C43 28 28 27 28 39", w: 10.5, eye: [28, 18], ring: 1, legs: [25, 31], arm: [42, 21], sit: 39 },
  hash: { sign: "#", d: "M21.5 7 L18.5 39 M38.5 7 L35.5 39 M11 16 H46 M9.5 31 H44.5", w: 8, eye: [28, 23.5], legs: [18.5, 35.5], arm: [45, 16], sit: 39 },
  at: { sign: "@", d: "M40 37 C31 42 10 41 10 23 C10 3 47 2 47 21 C47 32 36 32 35.5 25 V15", w: 6.2, eye: [25.5, 23], ring: 1, legs: [20, 33], arm: [46, 17], sit: 38 },
  braces: { sign: "{}", d: "M19 7 C12 7 14.5 14 14 18 C13.5 21 11 23 8 23 C11 23 13.5 25 14 28 C14.5 32 12 39 19 39 M37 7 C44 7 41.5 14 42 18 C42.5 21 45 23 48 23 C45 23 42.5 25 42 28 C41.5 32 44 39 37 39", w: 7.5, eye: [28, 23], ring: 1, legs: [18, 38], arm: [47, 22], sit: 39 },
  dollar: { sign: "$", d: "M28 4 V41 M41 13 C37 8 16 7 16 16 C16 25 41 20 41 30 C41 39 19 38 15 32", w: 8.5, eye: [28, 16], ring: 1, legs: [22, 34], arm: [41, 28], sit: 38 },
  percent: { sign: "%", d: "M42 7 L15 39 M34 32 a6.5 6.5 0 1 0 13 0 a6.5 6.5 0 1 0 -13 0", w: 7.5, eye: [17, 14], ring: 1, legs: [16, 40], arm: [42, 9], sit: 39 },
  tilde: { sign: "~", d: "M8 34 C10 16 21 16 28 26 C35 36 45 36 48 17", w: 11, eye: [18, 20], ring: 1, legs: [14, 38], arm: [48, 19], sit: 33 },
  semi: { sign: ";", d: "M28 31 C33 31 32 38 24 42", w: 13, eye: [28, 13], ring: 1, legs: [24, 32], arm: [33, 32], sit: 39 },
  prompt: { sign: ">", d: "M13 8 L39 23 L13 38", w: 10.5, eye: [37, 23], ring: 1, legs: [13, 28], up: 7, arm: [38, 19], sit: 37 },
  caret: { sign: "^", d: "M10 38 L28 11 L46 38", w: 11, eye: [28, 15], ring: 1, legs: [11, 45], arm: [38, 22], sit: 38 },
  equals: { sign: "=", d: "M11 10 H45 M11 36 H45", w: 9.5, eye: [28, 23], ring: 1, legs: [18, 38], arm: [45, 11], sit: 37 },
  para: { sign: "¶", d: "M44 8 H25 C9 8 9 29 25 29 H27 M28 8 V39 M40 8 V39", w: 7.5, eye: [21, 18.5], ring: 1, legs: [28, 40], arm: [43, 9], sit: 39 },
  loops: { sign: "⌘", d: "M20 16 V30 M36 16 V30 M21 15 H35 M21 31 H35 M20 15 h-5 a5.2 5.2 0 1 1 5 -5 z M36 15 v-5 a5.2 5.2 0 1 1 5 5 z M36 31 h5 a5.2 5.2 0 1 1 -5 5 z M20 31 v5 a5.2 5.2 0 1 1 -5 -5 z", w: 6, eye: [28, 23], ring: 1, legs: [15, 41], arm: [45, 12], sit: 40 },
  infinity: { sign: "∞", d: "M28 23 C22 12 8 11 8 23 C8 35 22 34 28 23 C34 12 48 11 48 23 C48 35 34 34 28 23", w: 8.5, eye: [40, 23], ring: 1, legs: [16, 38], arm: [47, 18], sit: 32 },
};
/** The body, and the darker lid of a sleeping eye. */
export const COLORS = {
  orange: ["#ff6a3d", "#a83412"], yellow: ["#f7b500", "#946a00"], green: ["#25c27e", "#0d7347"], blue: ["#5b8cff", "#264fb8"], pink: ["#e35bd8", "#8d2386"],
  cyan: ["#1fb9cc", "#0a6977"], red: ["#ff5d7a", "#a81f3d"], lime: ["#8fc21f", "#4f6e09"], violet: ["#a47bff", "#5c34b8"], brown: ["#c98a5a", "#7a4a24"],
};
/** Every choice can be switched off on its own. activity: "off", "rare" or "always". For "rare" draw again every TURN / 3 or so; a figure moves when its turn has come. */
export const DEFAULTS = { figures: true, activity: "rare", hover: true, change: true, chat: true };
export const TURN = 9000;
/** "watching" is no state of a thread: one that rests while others work for it. */
export const STATES = ["working", "waiting-for-you", "failed", "idle", "watching"];

const own = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
function hash(text) { // FNV-1a, then mixed: names that differ in one letter must not get neighbours
  let h = 0x811c9dc5;
  for (const char of String(text)) h = Math.imul(h ^ char.codePointAt(0), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
/** The same name gives the same figure for ever, as "mark:color". New marks change that, so add none to a published version without a new salt. */
export function pick(name) {
  const marks = Object.keys(MARKS), colors = Object.keys(COLORS);
  return `${marks[hash(name) % marks.length]}:${colors[hash(`${name}/color`) % colors.length]}`;
}
export const isLook = (look) => { const [mark, color, more] = String(look).split(":"); return more === undefined && own(MARKS, mark) && own(COLORS, color); };
/** A figure for each name, no two with the same sign while there are enough. What is chosen stands; names earlier in the list keep theirs when one is added at the end. */
export function cast(names, chosen = {}) {
  const looks = new Map(), marks = Object.keys(MARKS), colors = Object.keys(COLORS), used = [new Set(), new Set()];
  const take = (name, look) => { looks.set(name, look); look.split(":").forEach((part, i) => used[i].add(part)); };
  for (const name of names) if (own(chosen, name) && isLook(chosen[name])) take(name, chosen[name]);
  for (const name of names) if (!looks.has(name)) {
    const next = (all, part, i) => { const at = all.indexOf(part); return all.map((_, n) => all[(at + n) % all.length]).find((one) => !used[i].has(one)) ?? part; };
    const [mark, color] = pick(name).split(":");
    take(name, `${next(marks, mark, 0)}:${next(colors, color, 1)}`);
  }
  return looks;
}

/** Says for some seconds after a thread's state changed that it is new. The first sight of a thread is no change. */
export function changes(seconds = 4) {
  const seen = new Map();
  return (id, status, now = Date.now()) => {
    const last = seen.get(id);
    if (last?.status !== status) seen.set(id, { status, at: last ? now : -Infinity });
    return now - seen.get(id).at < seconds * 1000;
  };
}

/** The figure as SVG text. look: "mark:color" or any name. status: one of STATES. fresh: the state has just changed. Its movement is in bots.css. */
export function bot(look, status, { size = 28, fresh = false, settings = {}, now = Date.now() } = {}) {
  const { activity, hover, change } = { ...DEFAULTS, ...settings };
  const [mark, tint] = (isLook(look) ? look : pick(look)).split(":"), b = MARKS[mark], [color, dark] = COLORS[tint];
  const state = { working: "working", "waiting-for-you": "waiting", failed: "failed", watching: "watching" }[status] ?? "idle";
  const [ex, ey] = b.eye, [l1, l2] = b.legs, y = b.sit, y2 = y - (b.up ?? 0), [ax, ay] = b.arm, big = state === "waiting";
  const limb = (d) => `<path d="${d}" stroke="${color}" stroke-width="4.6"/>`;
  const part = (name, x, at, inner, pose = "") => `<g class="${name}" style="transform-origin:${x}px ${at}px${pose && `;transform:${pose}`}">${inner}</g>`;
  const cross = (r) => `M${ex - r} ${ey - r}l${2 * r} ${2 * r}m0 ${-2 * r}l${-2 * r} ${2 * r}`;
  const eye = (b.ring ? `<circle cx="${ex}" cy="${ey}" r="${big ? 11.8 : 10.6}" fill="${color}"/>` : "")
    + `<circle cx="${ex}" cy="${ey}" r="${big ? 9.4 : 8}" fill="${state === "idle" ? dark : "#fff"}"/>`
    + (state === "idle" ? `<path d="M${ex - 4.4} ${ey + 1}q4.4 3.8 8.8 0" stroke="#fff" stroke-width="2.6"/>`
      : state === "failed" ? `<path d="${cross(3.4)}" stroke="${INK}" stroke-width="3"/>`
      : part("blink", ex, ey, `<circle cx="${big ? ex : ex + 3}" cy="${big ? ey : ey + 1.6}" r="${big ? 4.8 : 4}" fill="${INK}"/>`));
  const body = `<path d="${b.d}" stroke="${color}" stroke-width="${b.w}"/>${eye}`;
  const step = (name, x, at, pose) => part(name, x, at, limb(`M${x} ${at}l2.5 ${(51.5 - at) / 2}l-3.5 ${(51.5 - at) / 2}h4`), pose);
  const inner = {
    working: () => `${step("l1", l1, y, "rotate(36deg)")}${step("l2", l2, y2, "rotate(-34deg)")}<g class="bob"><g transform="rotate(9 28 40)">${body}</g></g>`,
    waiting: () => `${limb(`M${l1} ${y}V53h-3M${l2} ${y2}V53h3`)}${part("wave", ax, ay, limb(`M${ax} ${ay}Q${ax + 9} ${ay - 3} ${ax > 44 ? 53 : 51} ${Math.max(ay - 17, 3)}`))}${body}`,
    failed: () => `<g transform="translate(1 8) rotate(-100 28 28)">${part("k1", l1, y, limb(`M${l1} ${y}L${l1 - 2} 51h-4`))}${part("k2", l2, y2, limb(`M${l2} ${y2}L${l2 + 3} 51h4`))}${body}</g>`,
    // A magnifying glass at its eye. The rim has the color of the text around it, and a ring in its own keeps the lens apart from that.
    watching: () => `${limb(`M${l1} ${y}V53h-3M${l2} ${y2}V53h3`)}<path d="${b.d}" stroke="${color}" stroke-width="${b.w}"/>${part("look", ex, ey, `<path d="M${ex + 8.5} ${ey + 9}L${Math.min(ex + 16, 51)} ${ey + 17}" stroke="currentColor" stroke-width="5"/><circle cx="${ex}" cy="${ey}" r="11.6" fill="${color}" stroke="currentColor" stroke-width="2.8"/><circle cx="${ex}" cy="${ey}" r="8" fill="#fff"/>${part("peer", ex, ey, `<circle cx="${ex + 2.4}" cy="${ey + 1.2}" r="4.4" fill="${INK}"/>`)}`)}`,
    idle: () => `<g transform="translate(0 ${52 - y - b.w / 2})">${limb(`M${l1} ${y}L${Math.max(l1 - 12, 4)} ${y + 2.5}v-3M${l2} ${y2}L${Math.min(l2 + 12, 52)} ${y + 2.5}v-3`)}${part("breath", 28, y + 2, body)}</g>`,
  }[state]();
  // Each has its own moment, so a full list doesn't twitch in step.
  const turn = Math.floor((now + hash(look) % TURN) / TURN) % 2;
  const classes = ["bot", state, activity === "always" && "always", activity === "rare" && !fresh && `rare t${turn}`, hover && "hover", change && fresh && "fresh"].filter(Boolean).join(" ");
  return `<svg class="${classes}" viewBox="0 0 56 56" width="${size}" height="${size}" aria-hidden="true"><g ${LINE}>${inner}</g></svg>`;
}
