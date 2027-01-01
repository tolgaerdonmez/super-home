// For the stop hook of a superagent: what it still has to do in the inbox, and whether its last message asks for something
// that has no card. Gets the hook's own input on stdin. Prints {"problems": [...], "note": "a line for the user"}.
import fs from "node:fs";
import { loadOrchestrators } from "../../orchestrators/orchestrator.ts";
import { here } from "./deliver.ts";
import { askedOnlyHere } from "./last-message.ts";
import { cardTask, messageCard, openMessageCard } from "./message-card.ts";
import { asks } from "./spoken.ts";
import { Store } from "./store.ts";
import { lastTurn } from "./turn.ts";

const store = new Store(), agent = process.argv[2] ?? "";
let problems = store.problems(agent);
let note: string | undefined;

try {
  const raw = process.stdin.isTTY ? "" : await Bun.stdin.text();
  const { last_assistant_message: text, transcript_path: file } = raw.trim() ? JSON.parse(raw) : {} as Record<string, unknown>;
  // Reading the session is the slow part, and most messages ask for nothing. A formatted card counts without `asks`.
  const formatted = messageCard(text);
  const wants = formatted !== null || (typeof text === "string" && asks(text).length > 0);
  const turn = typeof text === "string" && typeof file === "string" && wants && fs.existsSync(file) ? lastTurn(file) : null;
  let opened = false;
  // Without a session file whether the user is chatting cannot be told: the safe choice is no card.
  if (formatted && turn && !turn.live) {
    const asker = here(await loadOrchestrators(store.home));
    opened = openMessageCard(store, { agent, task: cardTask(store, agent, asker?.address.thread), asker, text }) !== null;
    if (opened) problems = store.problems(agent);
  }
  if (!opened) {
    const { missing, named } = askedOnlyHere(store, agent, text, turn, store.read().decisions.filter((d) => d.agent === agent));
    if (missing) problems.push(`Your message asks the user for something that has no card: "${missing.sentence.slice(0, 160)}". What stands only in the chat gets lost: \`ask\` it now, or \`revise\` the card it belongs to. If nothing is needed from the user after all, just end your turn again.`);
    if (named) note = `Bunun kartı var, karar kutusunda: "${named.question}"`;
  }
} catch (error) {
  console.error(`The last message was not checked: ${(error as Error).message}`);
}
console.log(JSON.stringify({ problems, note }));
