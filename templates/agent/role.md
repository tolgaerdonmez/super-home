# Role: <agent-name>

Describe the scope, responsibilities, and context this superagent owns.

## Tasks

Keep active tasks in `backlog.md`: status, worker thread, branch/PR, next step, and date.
When a task completes, move what lasts into the project's docs or `wiki/` (one fact once, link to it), then move the outcome to `archive.md` and settle the worker thread. Keep drafts and private notes in `wiki/scratch/` (`AGENTS.md`, "What goes where").

## Workers

- One worker thread per task.
- Start every brief with "You are a worker." Include the goal, scope, what done means, and where to write the report.
- Save changes with `python3 hooks/home.py save "<message>"` (or `git commit`).
