// The decision page on a copy of home, for the checks: another port, and a runtime that reaches nobody, so no agent ever hears of an answer.
import path from "node:path";
import { serve } from "../../decisions/screen/server.ts";
import { Store } from "../../decisions/store.ts";

const home = process.argv[2];
if (!home || path.resolve(home) === path.resolve(import.meta.dir, "../../..")) throw new Error("Name the folder of a copy");
/** Knows where a thread is, and nothing else. `serve` alone never sends anything. */
const quiet = { name: "quiet", whereAmI: () => null, presence: async () => "closed" as const, send: async () => { throw new Error("Nobody may hear of this"); }, link: async ({ environment, thread }: Record<string, string>) => `https://app.t3.codes/threads/${environment}/${encodeURIComponent(thread!)}` };
const server = serve({ store: new Store(home), port: 0, theme: () => "", runtimes: [quiet], remote: async () => null });
console.log(String(server.port));
process.stdin.on("end", () => process.exit(0)).resume();
