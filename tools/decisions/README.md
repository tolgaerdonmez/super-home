# Decisions

The inboxes for decisions the user has to take, one per superagent, with one page for all. The single canonical prompt agents follow is [AGENT.md](AGENT.md): every superagent loads it, and [WORKER.md](WORKER.md) is a symlink to the same content for the worker plugin. It asks for self-contained rich decision briefs in Markdown (`question`, `why`, option `label`/`detail`), with files, images and optional HTML visuals; there are no fixed character limits on decision text, only non-empty/format checks and semantic rules.

- `cli.ts`: the command, built on [`axi-sdk-js`](https://www.npmjs.com/package/axi-sdk-js)
- `store.ts`: the records and their rules, without packages
- `deliver.ts`: brings an answer to whoever asked
- `screen/`: the page where the user takes decisions, opened by the "Decisions" button in T3 Code
- `check.ts`: what `hooks/home.py` runs when a superagent ends its turn. `last-message.ts` and `spoken.ts` find asks in the last message, `message-card.ts` turns a message ending in the card format into a card by itself, `turn.ts` reads the turn from the session file
- the plugin for workers: `.claude-plugin/`, `bin/decisions`, `hooks/hooks.json`, `hook.ts`, `report.ts`, `WORKER.md` (symlink to `AGENT.md`); the stop hook also opens simple cards from `message-card.ts`
- `tool.json`: which harness in which runtime was tested

Once per clone: `cd tools/decisions && bun install --frozen-lockfile`. Tests: `bun test`, types: `bun run types`.

## The page

`bun tools/decisions/screen/open.ts` starts it on http://127.0.0.1:4390, or does nothing when it runs already. It keeps running until the Mac restarts.

The phone opens it over Tailscale at `https://<this Mac>.<tailnet>.ts.net:8450`. Set up once per Mac, and kept over restarts: `tailscale serve --bg --https=8450 http://127.0.0.1:4390`; to end it: `tailscale serve --https=8450 off`. The server lets in only the Tailscale account that owns this Mac (`screen/tailnet.ts`), not other people or machines in the tailnet. The Mac must be awake and online in Tailscale.

Its looks and colours follow T3 Code: it shows the theme picked in T3 Code's window. T3 Code has no official way to ask for it, so `screen/t3-window.ts` reads the desktop app's own storage; if an update breaks that, the page falls back to the default in `~/.t3/userdata/settings.json`. Question, why, options, review items and messages render safe Markdown in `screen/markdown.js` (raw HTML is text; links are http(s), mailto or tel). The T3 mod uses T3 Code's own `ChatMarkdown` instead. The colours of T3 Code's built-in themes are a copy from its source (`packages/shared/src/themePalettes.ts`) in `screen/built-in-themes.json`. The page's server commits what it writes into the inboxes, a few seconds later (`screen/save.ts`).

Documents given with `--file` open in a tab of their own (PDF, text, HTML, CSV, pictures; Office files download). Markdown files are rejected (put the text in the card or convert to PDF/text/HTML); older records with `.md` still open. They cannot run scripts or reach the page.

Every half hour the server asks `claude auth status` when the login ends (`screen/login.ts`). Using the login does not move that date. A day before, it makes a card in main's inbox, unless there is one already.

The buttons at the top show one superagent's cards or all. If the page ends by itself, `tmp/decisions-screen.log` says why.

Every card has **Kapat** next to **Ertele**, with its own confirmation: *"Agent'a bir şey gönderilmez; kart kapanır."* An optional note stays in the record and is never sent to an agent. Closing sends nothing, wakes nobody, and leaves no answer, message or warning behind. It works for open, postponed and answered cards that are not yet applied; a card that is applied or withdrawn is refused with a clear message. If several agents joined the card, all of them close with it and nobody takes it over as on `withdraw`. The page writes it only through its authenticated `/api/dismiss` route; there is no agent CLI command for it.

## Who gets the answer

`ask` stores where the asking agent can be reached (`asker`). The agent doesn't type it: each system it can run in has one file, `orchestrators/<name>/orchestrator.ts`, that says where an agent is, whether it is free, and how to send it a message. To support another system, write that file; without one everything works except the message.

1. The answer is saved first.
2. The page's server waits a minute after an answer (the user can take it back, and several answers become one message) and five seconds after a question. While more cards of the same agent wait, its answers are collected until the user is quiet for three minutes, ten at most, or has answered the last one; an urgent card is not held back. An answer the user gave another agent in the chat is passed on at once.
3. It goes to the thread that asked, also when that is settled: the message opens it again. If it is archived or deleted, it goes to the superagent that holds the inbox. After a takeover that is the superagent's new thread.
4. A thread that works, or that asks the user something itself, gets it when it is free: T3 Code would take the message as the answer to that question.
5. If sending fails, it is tried again. The card on the page shows how far it got, and `heard` in the record what the agent knows.

The stop hook is the second net: it reminds a superagent of what is not carried out, also when a worker has left an answer lying for two hours.

## Workers ask themselves

`ask` stops a superagent when the task has an open worker: one named `<task>: ...`, or one whose thread is in the task's backlog entry. `--mine "<why>"` goes on and keeps the reason in the record. The card shows the worker's name as a link to its thread, also on the phone (`/thread/<id>` asks the runtime for the address).

One question is one card, and a worker may open several: the page shows the cards of one task together, in the order they were asked (`at`). A review (`ask --review <file.json>`) puts small choices that belong together on one card; more than four bring a hint, more than 30 are refused. What the worker chose is selected; the record keeps only what the user changed (`answer.picks`).

### The plugin

The folder is a Claude Code plugin. T3 Code's provider "Home Worker" (`orchestrators/t3/settings.json`) starts Claude with `--plugin-dir <home>/tools`, which loads every plugin in there; nothing is written into the worker's project. The worker gets the command `decisions`, the canonical prompt `AGENT.md` (also at `WORKER.md`) at its start, and `hook.ts` at the end of each turn. That stops it at most once per turn, for:

- an answer it knows and has not carried out (once per answer), or a line of the user's without a reply
- an ask in its last message without a card (once per question; not when it answers another worker)
- a report to its superagent without the list "Chosen for the user", or with a choice that has no card

It does nothing for threads that are not a superagent's worker, and an error in it never holds a worker back. A cancelled or crashed turn has no such hook. The files are read at each hook, so a change here reaches running workers at once; `hooks.json` and `AGENT.md` only new sessions.

**Adding the provider disturbs no thread. Changing or removing its entry in T3 Code ends every turn that runs on it** (both tried in 0.1.17), so do that only when no worker runs. To switch the plugin off at once, take its files away instead: the provider is then a plain Claude.

`hooks/home.py` checks both ends of a worker's life: its provider and brief at launch, and its cards and report before it is settled.

## Several agents, one card

`join <card>` makes a record of its own for the agent that joins: its own id, asker and task, a copy of the question, and `joins: { id, why }`. So telling, carrying out, the stop hooks and settling a worker work for it as for any card. `cardOf` in `store.ts` says which card the user sees for a record; `everyone` is all who wait. An answer, a postponement and taking back are written to all of them under one lock; `apply` and `withdraw` only touch one. When the agent that asked withdraws, the first one that joined takes the card over (`was` names the old one, so the page keeps what the user had begun to write). A joined record whose card is gone or unreadable stands alone again.

Nothing here compares words: the agent names the card. `ask --step` only lists the other open steps. Only steps can be joined: what the user did is a fact for everybody, but the mod in T3 Code doesn't show who else waits, so a yes given there would cover something they never saw. When the mod draws `joined`, this rule can go. The login card can't be joined, it closes by itself.

The page names all of them on the card. `/api/state` gives them as `joined`, beside the cards, because the Decisions mod draws no card with a field it doesn't know; the mod shows such a card without the other names.

## Notes

Besides `answer.words`, for the whole card, the user can write under every option, chosen or not, and in a review under every question: `answer.notes`, place → text. A place is `<option>`, in a review `<item>` or `<item>.<option>`. Notes alone are an answer. Everything that tells an agent the answer names the notes first (`notesOf`, `answerText` in `store.ts`), because "almost this, but ..." can turn a pick around. In the CLI: `answer --note "<place>=..."`.

The page takes them as `notes` in `/api/answer`. `/api/state` says `notes: true`, so that another reader of it (the Decisions mod in T3 Code) offers them only to a server that keeps them. New fields go beside the cards there, not onto them: the mod refuses to draw a card with a field it does not know.

### On a spot of a picture

On the page, a tap on a large picture puts a number there and takes a note: `answer.spots`, a list of `{ picture, x, y, text }`. `picture` is the end of its address on the page (`picturesOf`), `x` and `y` are per cent from the left and the top. `notesOf` tells them after the other notes, numbered per picture. `spots.ts` draws those numbers into a copy of the picture, `tmp/decision-spots/`, with what macOS brings (`mark.js`, run by `osascript`), as soon as the answer is given, because the agent may change its picture later. The message and `show` name that file. If it can't be drawn, the answer goes without it. Whenever one is drawn, those older than 30 days go. `/api/state` says `spots: true`, like `notes`.

## Asks that stand only in the chat

When a superagent ends its turn, `spoken.ts` looks for sentences in its last message that ask the user for something (Turkish and English patterns).

- No card fits: the agent is stopped once for that question (`tmp/decisions-told.json` remembers it for two days).
- A card fits but is not named: no stop, only a line for the user that the card exists.
- Not checked: turns the user started or wrote in, turns that made or changed a card, and tools whose session file it cannot read (only Claude Code's is known).

It misses unusual wording and sometimes stops for a sentence that asks for nothing; ending the turn again is enough then.

The chat-ending shortcut is for simple choices only; rich decision briefs use `decisions ask`/`revise`. When the last message ends in the exact simple card format (`message-card.ts`: a paragraph, a blank line, a bold `?` question, then 2–4 numbered options with exactly one `(recommended)` or `(önerilen)`), the stop hook of a worker or superagent opens the card itself, with the asker linked. No card when the user is chatting in that turn, when an open card with the same question from the same asker exists, or when the format fails; then the check above runs as before. Without a readable session file the safe choice is no card.

## Records

Every write reads the card, changes it and writes it back under one lock (`Store.locked`, file `agents/.decisions.lock`), because agents, the page and git work on the same files. The system frees the lock when a process dies. Never write a card without it.

One file per decision in `agents/<agent>/decisions/<id>.json`, committed like everything else here. An id is used once over all inboxes. The state is worked out from what the file holds:

| State | Meaning |
|---|---|
| open | waits for the user |
| later | the user postponed it; open again on that day |
| answered | the agent has to act on it |
| applied | done |
| withdrawn | the user no longer has to decide, because the agent or the page took it back |
| dismissed | the user closed the card without answering; nothing was sent to any agent |

A dismissed record keeps everything it held for audit (`dismissed: { when, why? }`), but `stateOf` treats it as terminal: `unheard`, delivery, `list`, the page state and its counts ignore it. A backlog task whose status is "waiting for user" and that had a dismissed decision is not reported as missing a decision by `problems()` / `check`, so no agent is stopped to ask again. (Worker settlement in `hooks/home.py` still needs the same `dismissed` check in `undecided`.)

The idea comes from the cards in [Infinitary](https://github.com/infinitary-labs/infinitary-apps); no code was copied.

## HTML visuals (2.0.0)

`ask` and `revise` take `--html <file.html>` (card-level, up to 4) and `--html <optionId>=<file.html>` (per option); `revise --clear-html` clears them and `--html-height <px>` (80–4000, default 280) sets initial height. Review items can carry `html` too. The CLI injects T3 Code's own HTML render bootstrap (`html-render-assets.ts`, MIT — see `NOTICE.md`; publish/height-unit checks adapted in `t3-html.ts`) and writes `decision-<uuid>-html.html` into T3's attachments folder (`DECISIONS_T3_ATTACHMENTS_DIR` overrides discovery). Records store only `{ attachmentId, title, height, caption }`.

The T3 mod is `access: "full"` (`2.0.0`) and renders visuals with T3 Code's own `HtmlRenderFrame` (its own signed asset route, sandbox CSP, theme bridge, height fitting and full-screen dialog). Native options, notes, send/postpone/Kapat and keyboard shortcuts stay DOM. The standalone phone page never runs a second renderer: it serves a CSP-locked scriptless static tab at `/html-file/<id>/<index>` plus caption and an Open-in-T3 link.
