# Superagents

T3 Code mod that groups worker threads under their superagent, shows expressive status figures in the thread list and chat, and provides a mobile/desktop overview page. Works **completely standalone** — no decision inbox required.

## Install

Paste this to your coding agent in T3 Code:

> Install the T3 Code mod `https://github.com/tolgaerdonmez/super-home` (folder `orchestrators/t3/mods/superagents`) as `docs/for-agents.md` in `~/.t3-forge/t3-forge` says. Then read `docs/for-agents.md` and `docs/ONBOARDING.md` in `super-home` and walk me through setting up my home folder.

## Configuration

Stored in `~/.t3-forge/data/superagents/settings.json`:

```json
{
  "home": "/absolute/path/to/your-super-home",
  "decisions": "auto",
  "autoGroupByParent": true,
  "onboarded": true
}
```

- `home`: path to your plain-file home repo containing `agents/*/threads.json`. When missing or invalid, the mod enters a clean setup screen with a copy-paste onboarding prompt.
- `decisions`: `"auto"` (default — active only if `tools/decisions/` or `agents/*/decisions/` exists), `true`, or `false`.
- `autoGroupByParent`: `true` (default) groups child threads launched by a superagent using T3 Code's `parent` metadata even without post-tool hooks.

## Permissions (`uses`)

- `threads`: reads thread titles, states, projects and `parent` metadata to group workers under superagents and show live status.
- `open-thread`: opens the selected superagent or worker thread from the overview page.
- `open-mods`: opens the optional `decisions` mod when present and enabled.
