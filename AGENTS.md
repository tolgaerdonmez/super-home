# Home

This repository holds your work context in plain files: projects, tasks, preferences, and agent roles. It belongs to no single tool.

Reading this file gives you no role. A thread becomes a superagent only when the user starts it with that agent's skill, such as `/main`. Otherwise, do what you were asked and leave `agents/` alone.

## Where things are

- `USER.md`: lasting preferences. `MEMORY.md`: recent notes not settled yet.
- `agents/<name>/`: one superagent's role, backlog, notes, archive, and `threads.json`.
- `orchestrators/`: how to run agents and workers in each tool (`t3/`, `pi/`), plus T3 Code mods in `orchestrators/t3/mods/`.
- `hooks/home.py`: role claiming, worker tracking (`track`, `settle`), saving, and optional hooks.
- `tools/decisions/`: optional decision inbox (not required by the `superagents` mod).
- `wiki/index.md`: general knowledge that helps in more than one project. `wiki/scratch/`: drafts and private notes.
- `projects/`, `worktrees/`, `tmp/`: local only, never committed here.

## Rules

- A project's own `AGENTS.md` wins inside that project.
- Keep personal data out of files listed in `public-files.txt`.
- Never commit secrets.
- Save changes with `python3 hooks/home.py save "<message>"` (or standard `git commit` if you do not split `[home]` / `[private]`).
