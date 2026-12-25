// What a tool may ask of the system an agent runs in. A new system is one file,
// orchestrators/<name>/orchestrator.ts, with an Orchestrator as its default export.
// Tools keep the address without looking into it.
import fs from "node:fs";
import path from "node:path";

export type Address = Record<string, string>;
/** free: a message starts a turn. busy: it works. asking: it waits for the user. closed: a message can no longer wake it. */
export type Presence = "free" | "busy" | "asking" | "closed";
export type Orchestrator = {
  name: string;
  /** The address of the agent that runs this command, or null outside this system. */
  whereAmI(env: Record<string, string | undefined>): Address | null;
  /** Throws when the system itself cannot be reached. */
  presence(address: Address): Promise<Presence>;
  /** Throws when the message was not accepted. */
  send(address: Address, text: string): Promise<void>;
  /** A web address where the user can read and write in the agent's conversation. */
  link?(address: Address): Promise<string | null>;
};

export async function loadOrchestrators(home: string): Promise<Orchestrator[]> {
  const folder = path.join(home, "orchestrators");
  const files = fs.existsSync(folder)
    ? fs.readdirSync(folder).map((name) => path.join(folder, name, "orchestrator.ts")).filter((f) => fs.existsSync(f))
    : [];
  return Promise.all(files.map(async (file) => (await import(file)).default as Orchestrator));
}
