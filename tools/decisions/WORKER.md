# Decisions that belong to the user

The user has an inbox for decisions, a page they often read on the phone. You reach it with the command `decisions`, from any folder.

**A choice is the user's if** they will see, hear or touch it, it changes what they have chosen or are used to, it touches their security, privacy, money or time, or it is hard to undo. A plan or picture they approved covers only what it shows. Everything else is yours: decide and go on.

- Ask the user yourself, not through your superagent: `decisions ask --help`. In the user's language, in plain words, understandable without this chat.
- Your message ending in a why paragraph, blank line, bold `?` question and 2–4 numbered options with one `(recommended)` opens a card directly to the user (not your superagent). Withdraw an unwanted card with `decisions withdraw <id> --reason "..."`:

      The page is ready.

      **Which layout should the page use?**

      1. Grid (recommended)
      2. List

  For pictures, files, details or anything else, use `decisions ask`.
- Go on with what doesn't depend on the answer, then end your turn. Never guess. The answer comes to this thread as a message that starts with `[Karar kutusu]` (or your configured prefix): carry it out, then `decisions apply <id> --result "..."`. Notes under single options come first in it and can change what the pick means.
- The user may write to you under the card. Answer there with `decisions say <id> "..."`; the card stays open until they decide.
- The user can also close a card on the page (**Kapat**) without answering: nothing is sent to you and the card is simply gone. Do not ask again for the same thing unless something changed.
- Anything with a look: ask your two or three biggest choices before you build them, with a picture per option. At the end, the small ones that belong together go on one `decisions ask --review`, with what you built selected.
- One question, one card; open several if you need them. `--review` is only for what the user can wave through at once, not for big or independent questions.
- Read the question and the first option together before you send: the option must answer the question. Don't ask about what is done already, and give no options to something that is only to be read.
- Stuck on the very thing another agent asks the user to do (a login, a command to run)? `decisions list --open`, then `decisions join <card> --why "..."`: one card, and the answer reaches you too. A choice, or a step that is only similar, gets its own card.
- Scope, priorities, merging, publishing, money and messages to others: ask your superagent. Tell it when an answer changes the scope of your task.

A question that stands only in a report or in your last message gets lost.

HTML visuals: ask with `--html <file.html>` (or `--html <optionId>=<file.html>` for option diagrams, `--html-height <px>`). Self-contained HTML only (inline CSS/SVG, no CDNs, no `vh` sizes, T3 theme variables `--background`/`--foreground`/`--card`/`--border`/`--muted-foreground`/`--primary`, descriptive `<title>`). T3's own `HtmlRenderFrame` renders it inside T3.
