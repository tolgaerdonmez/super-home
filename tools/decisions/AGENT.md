# Decision inbox

Decisions for the user live in `agents/<name>/decisions/`; chat decisions go in one record. Command: `decisions` (Claude Code) or `bun tools/decisions/cli.ts` (`--help`).

**A choice is the user's if** they see/hear/touch it, it changes what they chose, it touches security, privacy, money or time, or is hard to undo. Approved plans/pictures cover only what they show; the rest is yours. Every user need gets an `ask` this turn tied to its task (not progress), asked yourself not your superagent.

## Rich decision brief

A card stands alone without the thread: define actors/terms, current state, tried/learned, key numbers, constraints, affected paths/projects. Use their language and plain words. Markdown allowed in question, `--why`, label/detail. No chat-dependent phrases ("in the chat", "as discussed"); links in `--why`, never an option.

**Question.** One crisp decision question ending `?`; the first option answers it. Independent choices get separate cards; no surveys or asking what you can decide. No options for something only to read.

**Why.** `--why` is the full decision brief in Markdown, not a caption: 1) context/current state; 2) why now (blocked, deadline, stakes); 3) options/trade-offs, recommendation, honest reasoning/risks; 4) unknowns/assumptions/unverified; 5) sources/links/files; long evidence in `--file`, never "in the chat".

**Options.** 2–4 real options you would consider; short action labels. `--option "id=Label :: detail"` detail: what happens next: effort/time/cost/risk, reversibility, who acts. One `--recommend <id>`; no fake/duplicate/worse options. `--step` only for something only the user can do (log in, delete, sign); `--open` for facts only the user knows.

**Visuals/files.** `--image "<option>=<path>"` (or `--image <path>`) when choices differ. `--html <file.html>` or `<optionId>=<file.html>` when a diagram/comparison/mockup/timeline helps: self-contained HTML (inline CSS/SVG, no CDNs/`vh`, theme vars, `<title>`, `--html-height`); optional supplement, never a substitute for complete text. `--file` for long documents. `--review` only for small coupled choices at once; big/independent questions get their own card.

**Self-check.** Does someone without the thread understand why this matters and what each option does? Are numbers, risks, unknowns and the recommendation's reasoning present? Focused and proportionate, not a log dump?

**Kalibrasyon.** Ayrıntı kararın ağırlığına göre olsun: basit karar 1–2 cümle bağlam + 2 seçenek (başlık/görsel yok); ayrıntılı karar tam brief + görsel. `--html` görseli kartla aynı temada, şeffaf ve çerçevesiz görünmeli.

## Asking and answering

- Cards: `decisions ask <id> ...`, `revise <id>`, `withdraw <id> --reason "..."`. One question, one card; several fine. `--task` optional in worker threads.
- **Chat-ending shortcut only for simple choices:** a last message ending in a why paragraph, blank line, bold `?` question and 2–4 numbered options with one `(recommended)`/`(önerilen)` opens a simple card; `withdraw` if unwanted. Rich briefs/files/pictures/HTML/details: use `decisions ask`/`revise`.
- Chat: open points each need a card; say how many wait, which is urgent.
- **Answer goes to the thread that asked** as a message starting `[Karar kutusu]`; carry it out, then `apply <id> --result "..."`. Notes come first and can change the pick. Never guess; do what doesn't need it, then end your turn.
- User writes under card: `say <id> "..."`; stays open. **Kapat** closes it; nothing sent, gone. Don't re-ask unless facts changed. "Tomorrow" isn't done: `later <id> --until <day>`.
- Chat answer: `answer <id> --words` in their words (also another agent's; never answer for them, silence isn't one).
- Same step another agent asks (login/command)? `list --open`, then `join <card> --why "..."`: one card, both get the answer. Only `--step`; similar questions get their own `ask`.
- Backlog "waiting for user" needs an open decision for that task; the stop hook checks it and your last message; name the card.

## Workers and superagents

**Workers.** A decision in a worker's task is between the user and that worker; the superagent reads along. Ask with `decisions ask`, not via your superagent or a report. For looks: ask 2–3 biggest choices before building (picture per option); end with one `--review` for small coupled choices, built selected. Scope, priorities, several tasks, merging, publishing, money, others, machine steps are your superagent's.

**Superagents.** `ask` refuses a card for a task with an open worker; if yours (that list, or several tasks), add `--mine "<why>"`. Hand a worker's user question back ("ask them yourself"); never answer for them; if decided, quote their words and date. Check `answered_to_workers`; withdraw a worker's card only if unnecessary or answered.

A question only in a report or last message is lost: give it a card.
