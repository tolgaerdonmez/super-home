// The hooks of a worker (hooks/hooks.json): `start` prints the canonical rules (AGENT.md), `stop` checks the end of its turn.
// Exit code 2 stops the agent once and shows it stderr. Anything that goes wrong here lets it end its turn.
import fs from "node:fs";
import path from "node:path";
import { loadOrchestrators } from "../../orchestrators/orchestrator.ts";
import { here, sameAddress } from "./deliver.ts";
import { askedOnlyHere, Told } from "./last-message.ts";
import { cardTask, messageCard, openMessageCard } from "./message-card.ts";
import { unreported } from "./report.ts";
import { answerText, owesReply, stateOf, Store, unheard } from "./store.ts";
import { lastTurn } from "./turn.ts";

type Input = { stop_hook_active?: boolean; last_assistant_message?: string; transcript_path?: string; agent_id?: string };

async function problems(input: Input): Promise<string[]> {
  const store = new Store(), { workerOf, work } = store.threadRole(), me = here(await loadOrchestrators(store.home));
  // The user's own threads and superagents are not workers; home's hook checks superagents.
  if (!workerOf || !me) return [];
  const who = JSON.stringify(me.address), told = new Told(store), found: string[] = [];
  const { decisions } = store.read(), mine = decisions.filter((d) => sameAddress(d.asker, me));

  // An answer this thread was not told yet arrives as its next message.
  const due = mine.filter((d) => (stateOf(d) === "answered" || (stateOf(d) !== "applied" && stateOf(d) !== "withdrawn" && stateOf(d) !== "dismissed" && owesReply(d))) && !unheard(d));
  const key = (d: (typeof due)[number]) => `${d.id} ${d.answer?.when ?? d.thread!.at(-1)!.when}`;
  const fresh = due.filter((d) => !told.of(who).includes(key(d)));
  told.add(who, ...fresh.map(key));
  const answered = fresh.filter((d) => d.answer), wrote = fresh.filter((d) => !d.answer);
  if (answered.length) found.push(`The user answered, and you have not said that it is done: ${answered.map((d) => `${d.id} (${answerText(d)})`).join(", ")}. Carry it out, then \`decisions apply <id> --result "..."\`. Still working on it: just end your turn again.`);
  if (wrote.length) found.push(`The user wrote to you under: ${wrote.map((d) => d.id).join(", ")}. Answer with \`decisions say <id> "..."\`.`);

  const turn = input.transcript_path && fs.existsSync(input.transcript_path) ? lastTurn(input.transcript_path) : null;
  if (!turn) return found;
  const boss = store.boss(workerOf)?.address.thread, peer = turn.said.match(/^(?:\[T3 Code: [^\]]*\]\s*)?\[T3 Code: the agent in T3 thread "([^"]+)"/)?.[1];
  const peerOnly = Boolean(peer && peer !== boss);
  // The user is not chatting with it, the message ends in the card format, and it is not a peer's question: the card opens itself.
  const opened = !peerOnly && !turn.live && messageCard(input.last_assistant_message)
    ? openMessageCard(store, { agent: workerOf, task: cardTask(store, workerOf, me.address.thread), asker: me, text: input.last_assistant_message }) !== null : false;
  // What another worker asked is answered to that worker.
  const { missing } = peerOnly || opened ? {} : askedOnlyHere(store, who, input.last_assistant_message, turn, mine);
  if (missing) found.push(`Your message asks for something: "${missing.sentence.slice(0, 160)}". If that is the user's to decide, ask them now with \`decisions ask\`: they don't read this message. If your superagent decides it and has your message, just end your turn again.`);

  // Home's rule: a worker reports in tmp/<task>/report.md and tells its superagent.
  const slug = work?.split(":")[0]!.trim() ?? "", report = path.join(store.home, "tmp", slug, "report.md");
  const reports = turn.sent.some((m) => m.includes("report.md")) && slug && fs.existsSync(report) && fs.statSync(report).mtimeMs >= turn.start;
  const lacks = reports ? unreported(fs.readFileSync(report, "utf8"), decisions.map((d) => d.id)) : null;
  if (lacks) found.push(`Your report ${report}: ${lacks}`);
  return found;
}

if (process.argv[2] === "start") {
  console.log(fs.readFileSync(path.join(import.meta.dir, "AGENT.md"), "utf8").trim());
} else {
  let found: string[] = [];
  try {
    const input = JSON.parse(await Bun.stdin.text()) as Input;
    if (!input.stop_hook_active && !input.agent_id) found = await problems(input);
  } catch (error) {
    console.error(`The decision inbox was not checked: ${(error as Error).message}`);
  }
  if (found.length) {
    console.error(found.join("\n"));
    process.exitCode = 2;
  }
}
