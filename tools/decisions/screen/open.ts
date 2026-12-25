// Behind the "Kararlar" button in T3 Code: makes sure the page runs, then ends. The page keeps running by itself.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Store } from "../store.ts";
import { codeVersion, PORT } from "./server.ts";

const url = `http://127.0.0.1:${PORT}`;
const home = new Store().home;

async function hello(): Promise<{ screen?: string; home?: string; version?: string; pid?: number } | null> {
  try { return await (await fetch(`${url}/api/hello`, { signal: AbortSignal.timeout(1000) })).json() as any; } catch { return null; }
}
async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 50; i++) { if (await check()) return true; await Bun.sleep(100); }
  return false;
}

const running = await hello();
if (running?.screen === "home-decisions" && running.home === home && running.version === codeVersion()) {
  console.log(`Karar sayfası açık: ${url}`);
  process.exit(0);
}
if (running?.screen === "home-decisions" && running.pid) { // older code, or another copy of home
  process.kill(running.pid);
  await until(async () => !(await hello()));
}
const log = fs.openSync(path.join(home, "tmp", "decisions-screen.log"), "a");
spawn(process.execPath, [path.join(import.meta.dir, "server.ts")], { cwd: home, detached: true, stdio: ["ignore", log, log] }).unref();
if (await until(async () => (await hello())?.home === home)) console.log(`Karar sayfası başladı: ${url}`);
else { console.error(`Karar sayfası başlamadı. Port ${PORT} dolu olabilir; ayrıntı: tmp/decisions-screen.log`); process.exit(1); }
