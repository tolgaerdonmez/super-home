# Architecture

## Template vs workspace

- **`super-home` (public template):** upstream source for `AGENTS.md`, hooks, orchestrators, docs and optional mods. Clone it read-only for reference (e.g. `~/.local/share/super-home`); do not keep your work or private data in it.
- **Your workspace (private repo):** created from the template at its own path (e.g. `~/my-home`, a separate directory and git repository) with your agents, backlogs, `USER.md`/`MEMORY.md`, `wiki/` and project data. All work and `hooks/home.py save` happen here.
- **Updates flow one way:** `super-home` → workspace as approved shared changes, preserving private files (see [UPGRADING.md](UPGRADING.md)). Installed mods can also update separately via `t3-forge` **Settings → Mods**.
- Both are plain files and git as the source of truth, sharing the same directory layout so updates flow cleanly between them.

## Core concepts

- **Workspace (home folder):** plain files (`AGENTS.md`, `USER.md`, `MEMORY.md`, `agents/<name>/`).
- **Knowledge:** project docs live in each project and its own `AGENTS.md` wins there; knowledge that helps more than one project lives in `wiki/` (start at `wiki/index.md`), with drafts and private notes in `wiki/scratch/`. Write a fact once and link to it; finished drafts move out and are deleted, parked ones start with "Parked", date and reason.
- **Role claiming:** `python3 hooks/home.py claim <name>` writes `active.id = "t3:<threadId>"` into `agents/<name>/threads.json`.
- **Worker tracking:**
  - Primary source: `agents/<name>/threads.json` (`workers`, `settled`), updated by `hooks/home.py` hooks, `orchestrators/pi/extension.ts`, or `hooks/home.py track|settle`.
  - Fallback (default on): T3 Code `thread.parent` metadata groups child threads under their lead superagent even without post-tool hooks.
- **Orchestrators:** each tool adapter lives at `orchestrators/<name>/orchestrator.ts` and implements the `Orchestrator` interface from `orchestrators/orchestrator.ts`.
  - `orchestrators/t3/` holds everything specific to T3 Code, including `mods/superagents/` and optional `mods/decisions/`.
  - `orchestrators/pi/` holds the optional Pi extension.

## Mod data & configuration

All runtime UI state lives in `t3-forge`'s data directory (`~/.t3-forge/data/superagents/` or `$T3_FORGE_HOME/data/superagents/`):

- `settings.json`: `{ "home": "<abs path>", "decisions": "auto" | true | false, "autoGroupByParent": true, "onboarded": true }`
- `rows.json`: sidebar row layout and density
- `figures.json`: figure visibility, motion settings, and assigned looks
- `order.json`: custom superagent order

To run mods directly from a local clean `super-home` template checkout (without installing a locked copy), add it to `~/.t3-forge/config.json`:

```json
{ "folders": ["/absolute/path/to/super-home/orchestrators/t3/mods"] }
```

Your own private mods continue to live in `~/.t3-forge/own/` (which takes precedence over `folders`).
