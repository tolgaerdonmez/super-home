# Home

This repository holds your work context in plain files: projects, tasks, preferences, and agent roles. It belongs to no single tool.

Reading this file gives you no role. A thread becomes a superagent only when the user starts it with that agent's skill, such as `/main`. Otherwise, do what you were asked and leave `agents/` alone.

## Where things are

- `USER.md`: lasting preferences. `MEMORY.md`: recent notes not settled yet.
- `agents/<name>/`: one superagent's role, backlog, notes, archive, and `threads.json`.
- `orchestrators/`: how to run agents and workers in each tool (`t3/`, `pi/`), plus T3 Code mods in `orchestrators/t3/mods/`.
- `hooks/home.py`: role claiming, worker tracking (`track`, `settle`), saving, and optional hooks.
- `tools/decisions/`: optional decision inbox (not required by the `superagents` mod).
- `wiki/index.md`: general knowledge that helps in more than one project. Start at the index; `wiki/scratch/` holds drafts and private notes, see below.
- `projects/`, `worktrees/`, `tmp/`: local only, never committed here.

## What goes where

Home tracks the work; the project holds its content. A project must be complete and make sense without home, so it never points to home. Take the first line that fits:

| Information | Place |
|---|---|
| About one project | that project's own docs, specs or plans layout (in a public project too, after a check for private information) |
| About a public project, but private: unfixed security holes, business plans | `wiki/scratch/<project>/` |
| How the user wants things done | `USER.md`, or `MEMORY.md` until it settles |
| State of running work | the agent's `backlog.md`: status, who, next step, link to the plan. A few lines per task, no findings |
| Useful in more than one project | `wiki/` |
| An idea without a project | `wiki/scratch/` |

- Write a fact once and link to it. Two copies drift apart.
- Drafts end. When the work is done, its lasting part moves into the project's docs or a wiki page and the draft is deleted in the same change; git keeps it. A draft kept on purpose starts with "Parked", the date and the reason.
- Once a month, give the user one list of drafts untouched for 30 days and not parked: delete or park each.
- An outdated page is corrected or deleted, not marked.

## Rules

- A project's own `AGENTS.md` wins inside that project.
- Keep personal data out of files listed in `public-files.txt`.
- Never commit secrets.
- Save changes with `python3 hooks/home.py save "<message>"` (or standard `git commit` if you do not split `[home]` / `[private]`).
