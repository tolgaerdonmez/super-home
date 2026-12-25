// What T3 Code's desktop window remembers about its theme. The window keeps this only in its own browser storage
// (Chromium's local storage: a LevelDB folder), so this reads that folder. It never writes there or locks it.
// T3 Code does not promise this format: when it cannot be read, the caller falls back to T3 Code's settings file.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ORIGIN = "_t3code://app\0\x01";
const WANTED = /^t3code:(theme|theme-appearance-mode|theme-follow-system|theme-halves:v1|themes:v1|environment-themes:v1)$/;
type Entry = { at: number; value: string | null };
type Found = Map<string, Entry>;

function varint(b: Buffer, p: number): [number, number] {
  let value = 0, scale = 1;
  for (;;) {
    const byte = b[p++];
    if (byte === undefined) throw new Error("cut off");
    value += (byte & 127) * scale;
    if (byte < 128) return [value, p];
    scale *= 128;
  }
}

function unsnappy(b: Buffer): Buffer {
  let [size, p] = varint(b, 0), o = 0;
  const out = Buffer.alloc(size);
  while (p < b.length) {
    const tag = b[p++]!, kind = tag & 3;
    if (kind === 0) {
      let length = tag >> 2;
      if (length >= 60) { const n = length - 59; length = b.readUIntLE(p, n); p += n; }
      length++;
      b.copy(out, o, p, p + length); p += length; o += length;
      continue;
    }
    const length = kind === 1 ? ((tag >> 2) & 7) + 4 : (tag >> 2) + 1;
    let back: number;
    if (kind === 1) back = ((tag >> 5) << 8) | b[p++]!;
    else { const n = kind === 2 ? 2 : 4; back = b.readUIntLE(p, n); p += n; }
    if (back < 1 || back > o || o + length > size) throw new Error("damaged");
    for (let i = 0; i < length; i++, o++) out[o] = out[o - back]!;
  }
  return out;
}

function keep(found: Found, key: Buffer, at: number, value: Buffer | null) {
  const name = key.toString("latin1");
  if (!name.startsWith(ORIGIN) || !WANTED.test(name.slice(ORIGIN.length))) return;
  const id = name.slice(ORIGIN.length), old = found.get(id);
  if (old && old.at > at) return;
  // The first byte says how the text is stored: 0 is UTF-16, 1 is Latin-1.
  found.set(id, { at, value: value && value.subarray(1).toString(value[0] === 0 ? "utf16le" : "latin1") });
}

function readTable(b: Buffer, found: Found) {
  if (b.length < 48 || b.readBigUInt64LE(b.length - 8) !== 0xdb4775248b80fb57n) throw new Error("not a table");
  const block = (offset: number, size: number) => {
    const raw = b.subarray(offset, offset + size);
    return b[offset + size] === 1 ? unsnappy(raw) : raw;
  };
  function* entries(b: Buffer): Generator<[Buffer, Buffer]> {
    const end = b.length - 4 - 4 * b.readUInt32LE(b.length - 4);
    let p = 0, key = Buffer.alloc(0), shared, own, size;
    while (p < end) {
      [shared, p] = varint(b, p); [own, p] = varint(b, p); [size, p] = varint(b, p);
      key = Buffer.concat([key.subarray(0, shared), b.subarray(p, p + own)]); p += own;
      yield [key, b.subarray(p, p + size)]; p += size;
    }
  }
  let p = b.length - 48, offset, size;
  for (let i = 0; i < 2; i++) [, p] = varint(b, p);
  [offset, p] = varint(b, p); [size, p] = varint(b, p);
  for (const [, handle] of entries(block(offset, size))) {
    const [start, next] = varint(handle, 0), [length] = varint(handle, next);
    for (const [key, value] of entries(block(start, length))) {
      const tag = key.readBigUInt64LE(key.length - 8);
      keep(found, key.subarray(0, -8), Number(tag >> 8n), (tag & 255n) === 1n ? value : null);
    }
  }
}

function readLog(b: Buffer, found: Found) {
  let p = 0, record: Buffer[] = [];
  while (p + 7 <= b.length) {
    const left = 32768 - (p % 32768);
    if (left < 7) { p += left; continue; }
    const size = b.readUInt16LE(p + 4), kind = b[p + 6]!;
    if (kind === 0 || p + 7 + size > b.length) return; // the end, or T3 Code is still writing it
    if (kind === 1 || kind === 2) record = [];
    record.push(b.subarray(p + 7, p + 7 + size)); p += 7 + size;
    if (kind !== 1 && kind !== 4) continue;
    const batch = Buffer.concat(record);
    let at = Number(batch.readBigUInt64LE(0)), q = 12, length;
    while (q < batch.length) {
      const put = batch[q++] === 1;
      [length, q] = varint(batch, q);
      const key = batch.subarray(q, q += length);
      let value: Buffer | null = null;
      if (put) { [length, q] = varint(batch, q); value = batch.subarray(q, q += length); }
      keep(found, key, at++, value);
    }
  }
}

/** The storage of the T3 Code app used last on this Mac. */
function newestStorage(): string | null {
  const apps = path.join(os.homedir(), "Library/Application Support");
  let best: [number, string] | null = null;
  for (const name of fs.readdirSync(apps)) {
    if (!name.startsWith("t3code")) continue;
    const folder = path.join(apps, name, "Local Storage/leveldb");
    const at = fs.statSync(folder, { throwIfNoEntry: false })?.mtimeMs;
    if (at && (!best || at > best[0])) best = [at, folder];
  }
  return best?.[1] ?? null;
}

let last: { folder: string; stamp: string; values: Record<string, string> } | null = null;

/** The window's theme keys without their "t3code:" prefix, or null when there is nothing to read. */
export function windowTheme(folder?: string): Record<string, string> | null {
  let from: string | null = folder ?? null;
  try {
    from ??= newestStorage();
    if (!from) return null;
    const files = fs.readdirSync(from).filter((f) => /\.(ldb|log)$/.test(f)).sort();
    const stamp = files.map((f) => { const s = fs.statSync(path.join(from!, f)); return `${f}:${s.size}:${s.mtimeMs}`; }).join();
    if (last?.folder === from && last.stamp === stamp) return last.values;
    const found: Found = new Map();
    for (const f of files) (f.endsWith(".log") ? readLog : readTable)(fs.readFileSync(path.join(from, f)), found);
    const values = Object.fromEntries([...found].filter(([, e]) => e.value !== null).map(([k, e]) => [k.slice("t3code:".length), e.value!]));
    last = { folder: from, stamp, values };
    return values;
  } catch {
    // T3 Code may be tidying these files right now: keep what was read last.
    return last && last.folder === from ? last.values : null;
  }
}
