# For every worker

Your brief names your task slug and the superagent's thread. `<home>` is the folder this file's `orchestrators/` lies in.

## When you finish, get stuck, or need the superagent

1. Commit your work on your branch in clean commits (no `Co-Authored-By` lines). Never `git push` unless your brief explicitly asks you to push. State the branch name and head commit hash in your report.
2. Write the details to `<home>/tmp/<task-slug>/report.md` (not inside your worktree). Include a short summary, changed files, test results, and any choices that need the user's input under:

       ## Chosen for the user

   - If there were none, write one non-bullet line: `None: <reason>`
   - Otherwise list each choice with the alternative you considered.

3. Send your superagent's thread a message with `t3_thread_send` (`mode: "queue"`, at most five lines): task slug, result, what you need from it, and the report path (`.../report.md`).
4. End your turn.

## Optional: Decision inbox

If `<home>/tools/decisions` is enabled in this workspace, follow the single canonical prompt in `<home>/tools/decisions/AGENT.md` (also reachable as `WORKER.md`) and ask user-facing decisions directly with `decisions ask` (or `bun <home>/tools/decisions/cli.ts ask`) instead of burying them in reports.
