# Decision inbox

Decisions: `agents/<name>/decisions/`; chat decisions are one record. Command: `decisions` (`--help`).

**A choice is the user's if** they see/hear/touch it, it changes what they chose, touches security/privacy/money/time, or is hard to undo. Approved plans/pictures cover only what they show; rest is yours. Every need gets an `ask` this turn tied to its task.

## Rich decision brief

Standalone: actors, state, tried, numbers, constraints, paths; user's language; Markdown; no chat phrases; links in `--why`, not options.

**Question.** One crisp question ending `?`; first option answers it; independent choices separate; no surveys.

**Why.** Markdown: context → why now/stakes → options/recommendation/risks → unknowns → sources; long evidence `--file`.

**Options.** 2–4 real options; `--option "id=Label :: detail"` (detail ~40–90: effort/cost/risk, reversibility, who acts); one `--recommend <id>`; no fake options; `--step`; `--open`.

**Visuals/files.** `--image` (`<option>=<path>`) when choices differ; `--html` (`<optionId>=<file>`) for diagrams/comparisons/mockups: self-contained (inline CSS/SVG, no CDNs/`vh`, theme vars, `<title>`, `--html-height`), supplement not substitute; `--file` a long document (PDF/text/HTML/Office/image, never `.md`); `--review` small coupled choices only.

**Kalibrasyon.** Ayrıntı kararın ağırlığına göre (hedef, sert sınır değil): basit 1–2 cümle + 2 seçenek, başlık/görsel yok (`why` ~120–250); orta ~300–450 + tek kompakt görsel; ayrıntılı ~500–700 + görsel. Görsel ayrıntıyı taşır, metin tekrar etmez. Uzun kanıt `--file`'da; beş başlığı her karta doldurma. `--html` görseli kart temasıyla, şeffaf/çerçevesiz.

## Asking and answering
- `ask`, `revise`, `withdraw --reason`; one question/card; `--task` optional in worker threads.
- Chat-ending shortcut only for simple choices: last message ends with why paragraph, blank line, bold `?` question, 2–4 numbered options, one `(recommended)`/`(önerilen)`; withdraw if unwanted. Rich briefs/files/HTML: use `ask`/`revise`.
- Chat: each open point a card; say how many wait and which is urgent.
- Answer goes to asking thread as `[Karar kutusu]`; carry out, then `apply <id> --result "..."`. Notes first may change pick. Never guess; do what doesn't need it, end turn.
- Under card: `say` keeps open; **Kapat** closes (don't re-ask unless facts changed); `later --until <day>`; `answer --words` records chat answer (never another agent's).
- Same step another agent asks? `list --open`, `join <card> --why "..."`; one card, both get answer (`--step` only); similar questions own `ask`.
- Backlog "waiting for user" needs open decision; stop hook checks; questions only in reports are lost: give a card.

## Workers and superagents
**Workers.** Worker decisions are between user and worker; superagent reads along. Use `decisions ask`, not superagent/report. Looks: ask 2–3 biggest choices before building (picture per option); end with one `--review` for small coupled choices, built selected. Scope/priorities/merging/publishing/money/machine steps are superagent's.
**Superagents.** `ask` refuses tasks with open workers; if yours add `--mine "<why>"`. Hand worker questions back ("ask them yourself"); never answer; if decided quote words+date. Check `answered_to_workers`; withdraw only if unnecessary/answered.
