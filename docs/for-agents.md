# For the agent setting up `super-home`

Your user wants to set up a `super-home` workspace and the standalone `superagents` T3 Code mod.

## Rules

1. **Ask before creating folders or editing T3 Code settings.** Read [ONBOARDING.md](ONBOARDING.md) and ask the short setup questions in normal chat first (do not assume a decision inbox exists).
2. **Never commit secrets or personal data** into public files.
3. **Leave `t3-forge` approval to the user.** Follow `~/.t3-forge/t3-forge/docs/for-agents.md` for mod installation; never bypass the user's confirmation dialog in T3 Code.
4. **Respect the knowledge split** (`AGENTS.md` → "What goes where"): project-specific docs stay in the project, cross-project knowledge goes in `wiki/` (start at `wiki/index.md`), and drafts/private notes go in `wiki/scratch/`. A finished draft moves and is deleted; a parked one starts with "Parked", date and reason. Never copy scratch content into public docs or the wiki without the user's say.

## Steps

1. **Check environment:** verify `git`, `python3`, `node` (26+ for `t3-forge`), and whether `~/.t3-forge/t3-forge` is already installed.
2. **Ask setup questions** from [ONBOARDING.md](ONBOARDING.md) in one concise chat message with recommended defaults.
3. **Create the home folder** (after the user answers):
   - Copy or clone this template into the chosen path (default `~/super-home`).
   - Write `.superhome.json` with `schemaVersion: 1` and `decisions: <true|false>`.
   - Create `agents/<name>/` for each requested superagent using `templates/agent/` (keep `agents/main/`); replace `<agent-name>` in `role.md` with the agent's name.
   - Run `python3 hooks/home.py setup` to initialize git hooks and local folders (`projects/`, `worktrees/`, `tmp/`).
   - Keep the starter `wiki/index.md` and `wiki/scratch/` so durable cross-project knowledge and drafts have a place.
   - If the user opted into the optional decision inbox, run `cd tools/decisions && bun install --frozen-lockfile` and include `orchestrators/t3/mods/decisions/` during mod setup.
4. **Configure the `superagents` mod:**
   Write `~/.t3-forge/data/superagents/settings.json` (respect `T3_FORGE_HOME` if set):
   ```json
   {
     "home": "/absolute/path/to/chosen-home",
     "decisions": "auto",
     "autoGroupByParent": true,
     "onboarded": true
   }
   ```
   (Set `"decisions": false` if the user wants it explicitly disabled.)
   If the user also enabled the `decisions` mod, write `~/.t3-forge/data/decisions/settings.json`:
   ```json
   {
     "home": "/absolute/path/to/chosen-home",
     "toolDir": "/absolute/path/to/super-home/tools/decisions",
     "page": "http://127.0.0.1:4390",
     "start": true
   }
   ```
   A custom `page` port is passed to the page server as `DECISIONS_PORT`; one page port serves one home.
5. **Install the mod(s)** (if not already installed):
   Guide the user through `node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/superagents --json` (or `folders` in `~/.t3-forge/config.json` when developing from a local checkout).
   If the user opted into the decision inbox, install it as a second mod:
   `node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/decisions --json`
   Each install waits for the user's approval: a prompt with the mod's rights appears in the T3 Code sidebar and the user must press Install there. The `decisions` mod has its own rights (`open-thread`, `open-link`, `writing-box`, `show-itself`) and therefore a second sidebar Install prompt. `bun` must be on the PATH of the process running the `t3-forge` hub, because the `decisions` server starts the page with `bun`.
6. **Verify:**
   - Confirm `<home>/agents/` and `<home>/.superhome.json` exist.
   - Confirm `~/.t3-forge/data/superagents/settings.json` points to the exact path.
   - Run `node cli/main.ts list --json` in `t3-forge` and verify every installed mod (`superagents`, and `decisions` if opted in) has no errors.
   - Tell the user to open `<home>` in T3 Code and run `/main` (or their first superagent's skill) in a new thread — it will appear in the `Superagents` mod right away.
