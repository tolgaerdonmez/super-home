// Where the superagents may stand on the page: a grid nobody sees. Each has a field of its own and walks only into a free one beside it, so nobody covers anybody or leaves the screen, by construction.

/** How large a figure can be. */
export const SIZES = [128, 112, 96, 84, 72, 64, 56];
const EDGE = 8, MOST = 3000, LINE = 20, STATE = 20, LEAST = 104, ASIDE = 128, ROAM = 32;

/** The largest figures with which `n` of them fit and still have room to walk. `lines(width)`: how many lines the longest name needs. */
export function measure(width, height, n, lines = () => 1) {
  if (n === 0) return null;
  const spare = Math.max(2, Math.ceil(n / 2));
  for (const room of [spare, 1, 0])
    for (const size of SIZES)
      // Beside the figure where the window is low, as a phone lying on its side is.
      for (const isAside of [false, true]) {
        const least = isAside ? size + 8 + ASIDE : Math.max(size + 16, LEAST), columns = Math.floor((width - EDGE) / (least + EDGE));
        if (columns < 1) continue;
        const field = (width - EDGE) / columns, own = Math.min(field - EDGE, isAside ? least + 40 : least + ROAM), count = lines(isAside ? own - size - 8 : own);
        const tall = isAside ? Math.max(size + 4, count * LINE + STATE) : size + 4 + count * LINE + STATE, rows = Math.floor((height - EDGE) / (tall + EDGE));
        if (columns * rows >= n + room) return { size, isAside, lines: count, columns, rows, field, deep: (height - EDGE) / rows, width: own, height: tall, left: EDGE / 2, top: EDGE / 2, total: height };
      }
  // More than the window holds: they stand still under each other, and the page scrolls.
  const size = SIZES.at(-1), columns = Math.max(1, Math.floor((width - EDGE) / (LEAST + EDGE))), field = (width - EDGE) / columns, own = field - EDGE, count = lines(own), tall = size + 4 + count * LINE + STATE, rows = Math.ceil(n / columns);
  return { size, isAside: false, lines: count, columns, rows, field, deep: tall + EDGE, width: own, height: tall, left: EDGE / 2, top: EDGE / 2, total: rows * (tall + EDGE) + EDGE, isFull: true };
}
/** Where in its field one stands: anywhere, or in the middle. */
export function spot(ground, cell, random = null) {
  const { columns, field, deep, width, height, left, top } = ground, room = [field - width, deep - height], at = room.map((free) => (random === null ? free / 2 : EDGE / 2 + random() * Math.max(free - EDGE, 0)));
  return { x: left + (cell % columns) * field + at[0], y: top + Math.floor(cell / columns) * deep + at[1] };
}
const rowOf = (ground, cell) => Math.floor(cell / ground.columns);

/** For those who stand still: in their order from the top, each row in the middle. */
export function tidy(ground, n) {
  const { columns, field, width, deep, height } = ground, rows = Math.ceil(n / columns), free = Math.max(ground.rows - rows, 0) * deep;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / columns), inRow = Math.min(columns, n - row * columns);
    // The room that is left goes above, between and below.
    return { x: ground.left + (columns - inRow) * field / 2 + (i % columns) * field + (field - width) / 2, y: ground.top + free * (row + 1) / (rows + 1) + row * deep + (deep - height) / 2 };
  });
}

/** Who stands where. `held`: the fields one has, two and more while it walks. */
export class Yard {
  constructor(ground, random = Math.random) { this.ground = ground; this.random = random; this.all = new Map(); }
  get cells() { return this.ground.columns * this.ground.rows; }
  taken() { return new Set([...this.all.values()].flatMap((one) => one.held)); }
  /** The rows at the bottom that belong to those who wait for the user. */
  get front() { const waiting = [...this.all.values()].filter((one) => one.waits).length; return this.ground.rows - Math.min(Math.ceil(waiting / this.ground.columns), this.ground.rows); }
  isFront = (cell) => rowOf(this.ground, cell) >= this.front;
  /** Everybody gets a field, those who wait first and at the front. Whoever was here keeps theirs where it can be. */
  settle(people) {
    const before = this.all, { columns, rows } = this.ground, free = new Set(Array.from({ length: this.cells }, (_, cell) => cell));
    this.all = new Map(people.map(({ id, waits }) => [id, { id, waits, cell: null, held: [] }]));
    const take = (one, cell) => { one.cell = cell; one.held = [cell]; free.delete(cell); }, some = (list) => list[Math.floor(this.random() * list.length)];
    for (const one of this.all.values()) { const cell = before.get(one.id)?.cell; if (cell !== null && cell !== undefined && free.has(cell)) take(one, cell); }
    for (const one of [...this.all.values()].filter((one) => one.cell === null).sort((a, b) => Number(b.waits) - Number(a.waits))) {
      const all = [...free], lowest = Math.max(...all.map((cell) => rowOf(this.ground, cell))), behind = all.filter((cell) => !this.isFront(cell));
      // Not all in one corner: each as far from the others as there is room.
      const near = (cell) => Math.min(columns + rows, ...[...this.taken()].map((other) => Math.abs(cell % columns - other % columns) + Math.abs(rowOf(this.ground, cell) - rowOf(this.ground, other))));
      const wanted = one.waits ? all.filter((cell) => rowOf(this.ground, cell) === lowest) : behind.length > 0 ? behind : all, far = Math.max(...wanted.map(near));
      take(one, some(wanted.filter((cell) => near(cell) === far)));
    }
  }
  /** Free fields beside this one, each with all that a walk there passes. */
  steps(cell, taken = this.taken()) {
    const { columns, rows } = this.ground, x = cell % columns, y = rowOf(this.ground, cell), out = [], isFree = (x, y) => x >= 0 && y >= 0 && x < columns && y < rows && !taken.has(y * columns + x);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (isFree(x + dx, y + dy)) out.push({ cell: (y + dy) * columns + x + dx, passes: [] });
    // Across a corner only where both fields beside the way are free, too.
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) if (isFree(x + dx, y + dy) && isFree(x + dx, y) && isFree(x, y + dy)) out.push({ cell: (y + dy) * columns + x + dx, passes: [y * columns + x + dx, (y + dy) * columns + x] });
    return out;
  }
  /** The first step of the shortest way to a field that `isGoal`, or null. */
  way(one, isGoal) {
    const taken = this.taken(), seen = new Set([one.cell]), queue = this.steps(one.cell, taken).map((step) => ({ step, at: step.cell }));
    for (const { step, at } of queue) {
      if (seen.has(at)) continue;
      seen.add(at);
      if (isGoal(at)) return step;
      for (const next of this.steps(at, taken)) if (!seen.has(next.cell)) queue.push({ step, at: next.cell });
    }
    return null;
  }
  beside(cell) { const { columns, rows } = this.ground, x = cell % columns; return [x + 1 < columns && cell + 1, x > 0 && cell - 1, cell + columns < columns * rows && cell + columns, cell >= columns && cell - columns].filter((one) => one !== false); }
  /**
   * No free way to the front is left, so somebody has to go aside first, perhaps several. As in a sliding puzzle the shortest
   * row of moves is looked for that brings everybody who waits to the front; who of them goes where doesn't matter.
   */
  push() {
    const all = [...this.all.values()];
    if (all.some((one) => one.held.length > 1)) return { step: null };
    const start = Array.from({ length: this.cells }, (_, cell) => { const one = all.find((other) => other.cell === cell); return one ? (one.waits ? "w" : "x") : "."; }).join(""), edge = this.front * this.ground.columns;
    /** How many rows are still to go. */
    const left = (field) => { let sum = 0; for (let cell = 0; cell < edge; cell++) if (field[cell] === "w") sum += this.front - rowOf(this.ground, cell); return sum; };
    // The most promising first, so that it stays a matter of some hundred looks.
    const seen = new Map([[start, { first: null, steps: 0 }]]), waiting = [];
    const add = (field, steps) => { (waiting[steps + 3 * left(field)] ??= []).push(field); };
    add(start, 0);
    for (let looks = 0; looks < MOST; looks++) {
      const now = waiting.find((list) => list?.length > 0)?.pop();
      if (now === undefined) break;
      const { first, steps } = seen.get(now);
      if (first && left(now) === 0) return { step: null, ask: all.find((one) => one.cell === first.from).id, askStep: { cell: first.to, passes: [] } };
      for (let to = now.indexOf("."); to >= 0; to = now.indexOf(".", to + 1)) for (const from of this.beside(to)) {
        if (now[from] === ".") continue;
        const [one, two] = from < to ? [from, to] : [to, from], next = now.slice(0, one) + now[two] + now.slice(one + 1, two) + now[one] + now.slice(two + 1);
        if (!seen.has(next)) { seen.set(next, { first: first ?? { from, to }, steps: steps + 1 }); add(next, steps + 1); }
      }
    }
    return { step: null };
  }
  /** What this one wants: `step`, or null to stay. `ask`: who walks first, and where, to make room. */
  plan(id) {
    const one = this.all.get(id);
    if (!one || one.held.length > 1) return { step: null };
    if (one.waits) {
      if (this.isFront(one.cell)) return { step: null };
      const step = this.way(one, this.isFront);
      if (step) return { step };
      return this.push();
    }
    // Nobody strolls into the way of one on its way to the front.
    if ([...this.all.values()].some((other) => other.waits && !this.isFront(other.cell))) return { step: null };
    // Whoever waits is at the front, so what is free there is anybody's. When somebody new needs it, `push` makes room.
    const steps = this.steps(one.cell);
    return { step: steps.length > 0 ? steps[Math.floor(this.random() * steps.length)] : null };
  }
  /** Shut in between others, one that wants to walk asks a neighbour that `mayGo` to go first. */
  neighbour(id, mayGo) {
    const beside = this.beside(this.all.get(id).cell);
    for (const one of this.all.values()) {
      if (one.waits || one.held.length > 1 || !beside.includes(one.cell) || !mayGo(one.id)) continue;
      const steps = this.steps(one.cell);
      if (steps.length > 0) return { id: one.id, step: steps[Math.floor(this.random() * steps.length)] };
    }
    return null;
  }
  /** It has both ends and what lies between, until it `arrived`. */
  go(id, step) { const one = this.all.get(id); one.held = [step.cell, one.cell, ...step.passes]; one.cell = step.cell; }
  arrived(id) { const one = this.all.get(id); if (one) one.held = [one.cell]; }
}
