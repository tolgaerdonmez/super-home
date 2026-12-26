<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/features-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/pictures/features-light.svg">
  <img alt="super-home — A plain-file workspace template for running superagents and worker threads across coding-agent orchestrators (T3 Code, Pi, Claude Code, Codex). It keeps the same layout as a personal home repo and bundles a standalone Superagents mod and an optional Decisions inbox. Plain files and git are the source of truth: Ask /main, Delegate, Work, Report; T3 Code mods included today; wiki included." src="docs/pictures/features-light.svg" width="900">
</picture>

<table>
  <tr>
    <td width="50%">
      <a href="orchestrators/t3/mods/superagents/README.md">
        <img src="docs/pictures/superagents-desktop.png" alt="Superagents mod in T3 Code: grouped superagent and worker threads, status figures and a decision card" width="100%">
      </a><br>
      <b>Superagents</b> — <a href="orchestrators/t3/mods/superagents/README.md">mod README</a>
    </td>
    <td width="50%">
      <a href="orchestrators/t3/mods/decisions/README.md">
        <img src="docs/pictures/decisions-inbox.png" alt="Decisions inbox page inside T3 Code with open cards" width="100%">
      </a><br>
      <b>Decisions</b> (optional) — <a href="orchestrators/t3/mods/decisions/README.md">mod README</a>
    </td>
  </tr>
</table>

Details and more screenshots are in each mod README.

- **`orchestrators/t3/mods/superagents/`** — a standalone `t3-forge` mod for T3 Code (thread grouping, ⌘1…9 jumps to superagents, customizable rows, expressive status figures, phone start page, guided Setup tab; no desktop sidebar button). Works **completely without a decision inbox**.
- **`orchestrators/t3/mods/decisions/` + `tools/decisions/`** — optional decision inbox mod, CLI, and web screen.

## How to use super-home

**`super-home` is a public template, not your personal workspace.** Keep it as an upstream source and work in your own private repository:

1. **Create your own private workspace from the template** — a separate folder and git repository for your agents, backlogs, `USER.md`/`MEMORY.md`, `wiki/`, notes and project data, for example `~/my-home`. Cloning the template there and then pointing `origin` at your own private repo (e.g. a private GitHub repository) keeps shared history for updates.
2. **Work only in your workspace.** Do not add your agents, notes or private data to a `super-home` checkout, and never push personal work to the template. If you keep a local copy of the template for reference, put it in its own clean directory (e.g. `~/.local/share/super-home`).
3. **Take updates from super-home into your workspace.** Keep `super-home` as a `template` remote, fetch new commits, inspect the diff and merge or copy only the shared changes (`hooks/home.py`, `orchestrators/`, `AGENTS.md`, docs) while preserving your private files. See [UPGRADING.md](docs/UPGRADING.md). Installed mods (`superagents`, `decisions`) can also update separately through `t3-forge` **Settings → Mods**.

## Quick start (agent-first)

Paste this prompt to your coding agent in T3 Code:

> Set up Superagents for me using `https://github.com/tolgaerdonmez/super-home` as the template.
> Read `docs/for-agents.md` and `docs/ONBOARDING.md` in that repo first.
> Create my own private workspace repo for it at a path like `~/my-home`, separate from the template checkout (don't work inside the super-home clone), and set it up so I can pull future super-home updates into my workspace.
> Ask me the short setup questions in this chat before creating folders or changing T3 Code settings, then install and verify everything so the Superagents mod in T3 Code shows my first superagent.

Or install just the `superagents` mod via [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge):

```sh
node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/superagents --json
```

When opened without a configured home folder, the **Setup** tab (**Customize… → Superagents**) and the phone start page show a setup screen with the exact onboarding prompt above.

## Structure

- `orchestrators/orchestrator.ts` — shared orchestrator interface (`loadOrchestrators`)
- `orchestrators/t3/` — T3 Code adapter, worker brief, example settings, and `mods/{superagents,decisions}/`
- `orchestrators/pi/` — optional Pi extension bridging hooks and worker tracking
- `agents/main/` — starter coordinator agent (`templates/agent/` for adding more)
- `hooks/home.py` — role claiming, worker tracking (`track`, `settle`), saving, and optional hooks
- `tools/decisions/` — optional decision inbox CLI, web screen, and worker plugin
- `tools/t3-plugins/` — mod test runner (`run`) and Playwright test suite (`test/`)
- `docs/` — [for-agents.md](docs/for-agents.md), [ONBOARDING.md](docs/ONBOARDING.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [UPGRADING.md](docs/UPGRADING.md)
- `wiki/index.md` — start page for general knowledge that helps more than one project; `wiki/scratch/` holds drafts and private notes (`AGENTS.md` → "What goes where")

## License

MIT — see [LICENSE](LICENSE).
