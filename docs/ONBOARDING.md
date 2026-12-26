# Onboarding Questions

`super-home` is the public template; the user's workspace is a separate private repository created from it. Ask these in normal T3 Code chat (no decision inbox required) before creating files or changing settings. Put the recommended choice first.

1. **Workspace folder path**
   - `(Recommended)` `~/my-home` (new private workspace repo created from the template, separate from the clean `super-home` template checkout e.g. `~/.local/share/super-home`; optional private GitHub remote later)
   - Connect an existing folder (`<path>`)
   - Custom path
2. **Initial superagents (roles)**
   - `(Recommended)` Single `main` coordinator
   - `main` plus 1–3 domain agents (ask for short kebab-case names)
3. **Orchestrator / hooks**
   - `(Recommended)` Keep current harness defaults; enable `hooks/home.py` hooks for Claude/Codex if using them
   - Manual / CLI tracking only (`python3 hooks/home.py track|settle`)
4. **Worker grouping fallback**
   - `(Recommended)` `threads.json` + automatic T3 `parent` grouping (`autoGroupByParent: true`)
   - `threads.json` only
5. **Optional Decision Inbox**
   - `(Recommended)` Skip for now (`superagents` works standalone)
   - Include `tools/decisions/` + `orchestrators/t3/mods/decisions/` (needs `bun`; the user approves a second mod prompt in T3 Code)
6. **T3 Code settings (`~/.t3/userdata/settings.json`)**
   - `(Recommended)` Leave untouched
   - Show proposed diff first, then apply (`python3 hooks/home.py t3 apply`)
7. **Language for agent docs/replies**
   - `(Recommended)` English (matches T3 Code UI)
   - User's preferred language

Knowledge placement follows `AGENTS.md` ("What goes where"): project docs stay in the project, cross-project knowledge goes in `wiki/` (start at `wiki/index.md`), and drafts or private notes go in `wiki/scratch/`.
