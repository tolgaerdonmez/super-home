# For the agent setting up a workspace from `super-home`

Your user wants their own private workspace created from the public `super-home` template, plus the standalone `superagents` T3 Code mod.

## Rules

1. **`super-home` is the template, not the workspace.** Treat a `super-home` checkout as read-only upstream source. Never create the user's agents, notes, wiki, private data or personal commits there, and never push personal work to it.
2. **Ask before creating folders or editing T3 Code settings.** Read [ONBOARDING.md](ONBOARDING.md) and ask the short setup questions in normal chat first (do not assume a decision inbox exists).
3. **Never commit secrets or personal data** into public files.
4. **Leave `t3-forge` approval to the user.** Follow `~/.t3-forge/t3-forge/docs/for-agents.md` for mod installation; never bypass the user's confirmation dialog in T3 Code.
5. **Respect the knowledge split** (`AGENTS.md` → "What goes where"): project-specific docs stay in the project, cross-project knowledge goes in `wiki/` (start at `wiki/index.md`), and drafts/private notes go in `wiki/scratch/`. A finished draft moves and is deleted; a parked one starts with "Parked", date and reason. Never copy scratch content into public docs or the wiki without the user's say.

## Steps

1. **Check environment:** verify `git`, `python3`, `node` (26+ for `t3-forge`), and whether `~/.t3-forge/t3-forge` is already installed.
2. **Ask setup questions** from [ONBOARDING.md](ONBOARDING.md) in one concise chat message with recommended defaults. Confirm the workspace path (recommended `~/my-home`, distinct from any `super-home` template checkout) and whether the user wants a private remote (e.g. a private GitHub repository) now or later. Do not create a remote or push without their say.
3. **Keep the template checkout and the workspace separate** (after the user answers):
   - **Template source:** if a clean local checkout is needed, clone it outside the workspace, e.g. `git clone https://github.com/tolgaerdonmez/super-home ~/.local/share/super-home`, and keep it clean. Otherwise read files from GitHub.
   - **Create the workspace** at the chosen path from the template. Prefer cloning the template so shared history lets future updates merge cleanly, then re-origin to the user's private repo (or leave no remote for now):
     ```sh
     git clone https://github.com/tolgaerdonmez/super-home <workspace>
     cd <workspace>
     git remote rename origin template
     # if the user has a private repo (push only when they ask):
     git remote add origin <private-repo-url>
     git push -u origin main
     ```
     If the user chose an existing folder, or a copy without git history is preferable, copy the template files there and `git init`; updates can then be applied by file diff (see [UPGRADING.md](UPGRADING.md)). Keep the `template` remote pointing at `https://github.com/tolgaerdonmez/super-home.git` when history is shared.
   - Write `<workspace>/.superhome.json` with `schemaVersion: 1` and `decisions: <true|false>`.
   - Create `<workspace>/agents/<name>/` for each requested superagent using `templates/agent/` (keep `agents/main/`); replace `<agent-name>` in `role.md` with the agent's name.
   - Run `python3 hooks/home.py setup` **in the workspace** to initialize git hooks and local folders (`projects/`, `worktrees/`, `tmp/`).
   - Keep the starter `wiki/index.md` and `wiki/scratch/` in the workspace so durable cross-project knowledge and drafts have a place.
   - If the user opted into the optional decision inbox, run `cd <workspace>/tools/decisions && bun install --frozen-lockfile` and include `orchestrators/t3/mods/decisions/` during mod setup.
4. **Configure the `superagents` mod:**
   Write `~/.t3-forge/data/superagents/settings.json` (respect `T3_FORGE_HOME` if set):
   ```json
   {
     "home": "/absolute/path/to/your-workspace",
     "decisions": "auto",
     "autoGroupByParent": true,
     "onboarded": true
   }
   ```
   (Set `"decisions": false` if the user wants it explicitly disabled.)
   If the user also enabled the `decisions` mod, write `~/.t3-forge/data/decisions/settings.json`:
   ```json
   {
     "home": "/absolute/path/to/your-workspace",
     "toolDir": "/absolute/path/to/your-workspace/tools/decisions",
     "page": "http://127.0.0.1:4390",
     "start": true
   }
   ```
   `home` and `toolDir` point at the user's workspace, not at the `super-home` template checkout. A custom `page` port is passed to the page server as `DECISIONS_PORT`; one page port serves one home.
5. **Install the mod(s)** (if not already installed):
   Guide the user through `node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/superagents --json` (or `folders` in `~/.t3-forge/config.json` pointing at a clean template checkout when developing locally).
   If the user opted into the decision inbox, install it as a second mod:
   `node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/decisions --json`
   Each install waits for the user's approval: a prompt with the mod's rights appears in the T3 Code sidebar and the user must press Install there. The `decisions` mod has its own rights (`open-thread`, `open-link`, `writing-box`, `show-itself`) and therefore a second sidebar Install prompt. `bun` must be on the PATH of the process running the `t3-forge` hub, because the `decisions` server starts the page with `bun`.
6. **Verify:**
   - Confirm `<workspace>/agents/` and `<workspace>/.superhome.json` exist.
   - Confirm `~/.t3-forge/data/superagents/settings.json` points to the exact workspace path.
   - Run `node cli/main.ts list --json` in `t3-forge` and verify every installed mod (`superagents`, and `decisions` if opted in) has no errors.
   - Tell the user to open `<workspace>` in T3 Code and run `/main` (or their first superagent's skill) in a new thread — it will appear in the `Superagents` mod right away.
7. **Future updates:** keep the `template` remote (and/or clean template checkout) in place. Later updates flow from `super-home` into the workspace per [UPGRADING.md](UPGRADING.md), preserving private content. Installed mods can also update through `t3-forge` **Settings → Mods**.
