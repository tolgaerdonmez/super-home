// Pictures with the spots marked the user wrote a note on. Drawn by macOS itself (mark.js); without one the answer still says where.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { type Decision, picturesOf } from "./store.ts";

/** One file per picture with spots. Everybody who waits for one card shares it; a new answer gets a new one. */
export function markedPictures(home: string, d: Decision): { from: string; to: string; spots: { x: number; y: number }[] }[] {
  const { spots = [], when = "" } = d.answer ?? {}, pictures = picturesOf(d);
  return [...new Set(spots.map((s) => s.picture))].flatMap((name) => {
    const from = pictures.get(name)?.file;
    return from ? [{ from: path.resolve(home, from), to: path.join(home, "tmp/decision-spots", `${d.joins?.id ?? d.was ?? d.id}-${name.replaceAll("/", "-")}-${when.replace(/\D/g, "")}.png`), spots: spots.filter((s) => s.picture === name).map(({ x, y }) => ({ x, y })) }] : [];
  });
}
/** Those that are there. */
export const markedFiles = (home: string, d: Decision) => markedPictures(home, d).map((p) => p.to).filter((file) => fs.existsSync(file));

const KEEP = 30 * 864e5;
/** Draws what is missing. As soon as the answer is given, because the agent may change its picture later. */
export async function drawSpots(home: string, d: Decision): Promise<void> {
  for (const { from, to, spots } of markedPictures(home, d)) {
    if (fs.existsSync(to)) continue;
    const folder = path.dirname(to);
    fs.mkdirSync(folder, { recursive: true });
    for (const old of fs.readdirSync(folder)) if (old.endsWith(".png") && Date.now() - fs.statSync(path.join(folder, old)).mtimeMs > KEEP) fs.rmSync(path.join(folder, old), { force: true });
    await promisify(execFile)("osascript", ["-l", "JavaScript", path.join(import.meta.dir, "mark.js"), from, to, JSON.stringify(spots)], { timeout: 10_000 });
  }
}
