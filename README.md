# super-home

A plain-file workspace template for running **superagents** and worker threads across coding-agent orchestrators (T3 Code, Pi, Claude Code, Codex). It keeps the same layout as a personal `home` repo and bundles:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/features-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/pictures/features-light.svg">
  <img alt="How super-home runs a superagent's work: You hand one setup prompt to the superagent /main, which delegates to worker threads in their own harnesses. Workers use local project folders and write reports; when a choice is yours they ask the optional decision inbox, whose cards appear in T3 Code or the phone inbox. Rules and hooks track threads and save changes, and the Superagents and optional Decisions mods live in the T3 Code window. A four-step first run shows install, needs-setup prompt, seven questions, then home and settings written." src="docs/pictures/features-light.svg" width="900">
</picture>


- **`orchestrators/t3/mods/superagents/`** — a standalone `t3-forge` mod for T3 Code (thread grouping, customizable rows, expressive status figures, desktop/mobile overview page, guided setup screen). Works **completely without a decision inbox**.
- **`orchestrators/t3/mods/decisions/` + `tools/decisions/`** — optional decision inbox mod, CLI, and web screen.

## Quick start (agent-first)

Paste this prompt to your coding agent in T3 Code:

> Set up Superagents for me using `https://github.com/tolgaerdonmez/super-home`.
> Read `docs/for-agents.md` and `docs/ONBOARDING.md` in that repo first.
> Ask me the short setup questions in this chat before creating folders or changing T3 Code settings, then install and verify everything so the Superagents mod in T3 Code shows my first superagent.

Or install just the `superagents` mod via [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge):

```sh
node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/superagents --json
```

When opened without a configured home folder, the mod shows a setup screen with the exact onboarding prompt above.

## Structure

- `orchestrators/orchestrator.ts` — shared orchestrator interface (`loadOrchestrators`)
- `orchestrators/t3/` — T3 Code adapter, worker brief, example settings, and `mods/{superagents,decisions}/`
- `orchestrators/pi/` — optional Pi extension bridging hooks and worker tracking
- `agents/main/` — starter coordinator agent (`templates/agent/` for adding more)
- `hooks/home.py` — role claiming, worker tracking (`track`, `settle`), saving, and optional hooks
- `tools/decisions/` — optional decision inbox CLI, web screen, and worker plugin
- `tools/t3-plugins/` — mod test runner (`run`) and Playwright test suite (`test/`)
- `docs/` — [for-agents.md](docs/for-agents.md), [ONBOARDING.md](docs/ONBOARDING.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), [UPGRADING.md](docs/UPGRADING.md)

## License

MIT — see [LICENSE](LICENSE).
