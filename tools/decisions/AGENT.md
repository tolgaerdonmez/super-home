# Decision inbox

Every superagent has an inbox, `agents/<name>/decisions/`; the user sees all of them on one page, often on the phone. What they decide in the chat goes into the same record.

    bun tools/decisions/cli.ts            your inbox
    bun tools/decisions/cli.ts --help     the commands

In Claude Code the same command is `decisions`. The messages with the user's answers use that name.

- Everything you need from the user gets an `ask` in the same turn, tied to its task. Not progress, and not what you can decide yourself.
- Last message ending in a why paragraph, blank line, bold `?` question and 2–4 numbered options with one `(recommended)`/`(önerilen)` opens a card. It asks the user directly, not your superagent; `withdraw` if unwanted.
- Offer 2 to 4 options you would really consider and recommend one. `--step` is for something only the user can do (log in, delete, sign). `--open` is for facts the user alone knows.
- When the options look different, give each its own picture: `--image "<option>=<path>"`. The user picks by the picture.
- One question, one card, and several cards are fine. `--review` is only for small choices that belong together and that the user can wave through at once. Each is understandable without the chat, in the language the user writes in. Links go into `--why`, a document into `--file`.
- In the chat, ask only about what you two are discussing. A list of open points there is lost: each needs its card. Say how many wait and which is urgent.
- **The answer goes to the thread that asked.** as a message that starts with "[Karar kutusu]". Carry it out, then `apply` it. Notes under single options come first in it and can change what the pick means.
- "I'll do it tomorrow" does not finish a step: `later --until` that day, and the card comes back.
- When the user answers in the chat, record it with `answer --words` in their own words. This works for others' decisions too (`list --agent <name>`); whoever asked is told. Never answer for them; silence is not an answer.
- Another agent has a card for the very step you wait for? `join <card>`.
- An answered question is not asked again unless the facts changed.
- User can close a card (**Kapat**); no answer is sent.
- "waiting for user" in the backlog needs an open decision for that task; the stop hook checks it. It also reads your last message: an ask without a card stops you. When the card exists, name it.
- The page's server makes `claude-login-<date>` a day before the login ends. When the user answers "aç", open a Terminal window with `claude auth login`.

## Workers

**A decision inside a worker's task is between the user and that worker:** the worker asks, the answer goes to the worker, and they talk under its card. You read along; you are not a stop on the way.

- `ask` refuses a card for a task with an open worker. Scope, priorities, several tasks, merging, publishing, money, messages to others and steps on this machine are yours: add `--mine "<why>"`.
- A worker sends you a question that is the user's: hand it back ("ask them yourself") with what you know. Never answer it for them. If they decided it already, quote their words and the date.
- Withdraw a worker's card only when it is unnecessary or answered already.
- Your inbox shows which worker asked, and under `answered_to_workers` what the user told them. Look at it in every follow-up: an answer can touch the scope or another worker.


HTML visuals: `--html file.html` (card) or `--html optionId=file.html` (per option) attaches a self-contained HTML visual rendered by T3 Code's own HtmlRenderFrame (no external CDNs, no `vh` heights, use `--background/--card/--border/--foreground/--muted-foreground/--primary` CSS vars, clear `<title>`, leave top-right corner clear for expand). `revise --html ...` replaces and `revise --clear-html` removes; `--html-height <px>` sets initial height (default 280). Phone page shows caption + scriptless static link only.
