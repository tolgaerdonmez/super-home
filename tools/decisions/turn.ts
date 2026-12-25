// The turn that just ended, read from the end of the session file: these files grow to hundreds of megabytes.
import fs from "node:fs";

const CHUNK = 4 << 20, MOST = 48 << 20;
/** What arrives as a user message but was not written by the user. */
const AUTOMATIC = /^\s*(The thread you launched|\[T3 Code|\[Karar kutusu|<(?!pasted)|Stop hook|This session|Update on pull|Pull request)/;
/** Written into the session in the middle of a turn, by hooks and by the harness. */
const INSIDE = /^\s*(Stop hook|Tool loaded\.\s*$)/;

const words = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.filter((p) => p?.type === "text").map((p) => p.text).join("\n") : "";

/** `live`: the user took part in it. `said`: what it began with. `sent`: messages the agent sent to other threads. */
export type Turn = { start: number; live: boolean; said: string; sent: string[] };

/** Null when it cannot be told. */
export function lastTurn(file: string): Turn | null {
  const handle = fs.openSync(file, "r");
  try {
    let at = fs.fstatSync(handle).size, rest = Buffer.alloc(0), live = false;
    const sent: string[] = [];
    for (let read = 0; at > 0 && read < MOST; ) {
      const size = Math.min(CHUNK, at), part = Buffer.alloc(size);
      fs.readSync(handle, part, 0, size, at -= size);
      read += size;
      const all = Buffer.concat([part, rest]), cut = at > 0 ? all.indexOf(10) + 1 : 0;
      if (at > 0 && !cut) { rest = all; continue; } // one line longer than the chunk
      rest = all.subarray(0, cut);
      for (const line of all.subarray(cut).toString("utf8").split("\n").reverse()) {
        if (!/"type":\s*"(user|attachment)"|"name":\s*"[^"]*_send"/.test(line)) continue;
        let entry: any;
        try { entry = JSON.parse(line); } catch { continue; }
        if (entry.isSidechain || entry.isMeta) continue;
        if (entry.type === "assistant") {
          for (const p of entry.message?.content ?? []) if (p?.type === "tool_use" && /_send$/.test(p.name)) sent.push(String(p.input?.message ?? ""));
          continue;
        }
        if (entry.type === "attachment") {
          const said = entry.attachment?.type === "queued_command" ? words(entry.attachment.prompt) : "";
          if (said && !AUTOMATIC.test(said)) live = true;
          continue;
        }
        const said = entry.type === "user" ? words(entry.message?.content) : "";
        if (!said.trim() || INSIDE.test(said)) continue;
        return { start: Date.parse(entry.timestamp), live: live || !AUTOMATIC.test(said), said, sent };
      }
    }
    return null;
  } finally { fs.closeSync(handle); }
}
