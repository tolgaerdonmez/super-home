# Upgrading

## Mods (`superagents` / `decisions`)

- Installed via `t3-forge`: updates appear in **Settings → Mods** once a day. Review the diff and approve the update there.
- Loaded via `config.json` `folders`: `git pull` inside your `super-home` checkout; `t3-forge` reloads changed files automatically.

## Home template

Your personal home repository diverges as you add agents, backlogs, and notes, so do not blindly overwrite it.

1. Compare `schemaVersion` in your `.superhome.json` against the latest `super-home` release.
2. Have your agent diff `hooks/home.py`, `orchestrators/`, and `AGENTS.md` between your repo and the new tag.
3. Apply only the shared changes you approve, keeping your `agents/` data, `USER.md`, and `MEMORY.md` intact.
