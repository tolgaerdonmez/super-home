// The page writes answers into files that belong to a superagent. It also commits them, so no agent is stopped for them.
import path from "node:path";
import type { Store } from "../store.ts";

/** Long enough for several answers in a row, shorter than the minute until the agent hears of them. */
const QUIET = 5_000, AGAIN = 60_000;

async function homeSave(home: string, files: string[]): Promise<string | null> {
  const run = Bun.spawn(["python3", path.join(home, "hooks", "home.py"), "save", "decisions: from the page", ...files], { cwd: home, stdout: "ignore", stderr: "pipe", timeout: 60_000 });
  const error = await new Response(run.stderr).text();
  return (await run.exited) === 0 ? null : error.trim() || "home.py save failed";
}

export class Saver {
  private files = new Set<string>();
  private due = 0;
  private busy = false;
  private said = "";
  constructor(private store: Store, private log: (text: string) => void, private save = homeSave) {
    store.onWrite = (file) => { this.files.add(file); this.due = Date.now() + QUIET; };
  }

  async round(now = Date.now()) {
    if (this.busy || !this.files.size || now < this.due) return;
    this.busy = true;
    const files = [...this.files];
    this.files.clear();
    try {
      const error = await this.save(this.store.home, files);
      if (error) { // for example offline: committed, but not pushed
        for (const f of files) this.files.add(f);
        this.due = Date.now() + AGAIN;
        if (error !== this.said) this.log(`not saved, trying again every minute: ${error}`);
      }
      this.said = error ?? "";
    } finally { this.busy = false; }
  }
}
