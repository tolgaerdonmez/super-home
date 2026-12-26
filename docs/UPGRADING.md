# Upgrading

`super-home` is the public template; your workspace is its own private git repository created from it. Updates flow one way: **`super-home` → your workspace**. Never push your workspace work to `super-home`.

## Mods (`superagents` / `decisions`)

- Installed via `t3-forge`: updates appear in **Settings → Mods** once a day. Review the diff and approve the update there. Mods can update independently of your workspace files.
- Loaded via `config.json` `folders`: `git pull` inside the local template checkout that `folders` points at (keep it clean and separate from your workspace); `t3-forge` reloads changed files automatically.

## Your workspace ↔ `super-home`

If your workspace was cloned from the template (recommended), it shares git history with `super-home`. Keep the template as a remote:

```sh
# once, in your workspace
git remote add template https://github.com/tolgaerdonmez/super-home.git
# if origin still points at the template:
git remote rename origin template
git remote add origin <your-private-repo-url>
```

When you want template updates:

```sh
git fetch template --tags
git log --oneline HEAD..template/main
git diff HEAD...template/main -- hooks/ orchestrators/ AGENTS.md docs/ README.md .superhome.json
```

Apply only the shared changes you approve:

- Merge or cherry-pick shared commits, e.g. `git merge template/main` or `git cherry-pick <commit>`. Resolve conflicts so your `agents/`, `USER.md`, `MEMORY.md`, `wiki/` and other private content stay intact. Never `git reset --hard` or force-overwrite your workspace.
- Or copy the changed shared files (`hooks/home.py`, `orchestrators/`, `AGENTS.md`, `docs/`, etc.) by hand after reading the diff.
- Compare `schemaVersion` in your `.superhome.json` against the template's `.superhome.json`. It is a marker to compare during upgrades; there is no automatic updater. Follow any migration notes in the shared commit when it changes.
- After upgrading `hooks/`, run `python3 hooks/home.py setup` in your workspace again; run `python3 -m unittest hooks.test_home` if you want to check the shared hooks locally.

If your workspace was created by copying files without git history (no merge base), clone or fetch `super-home` separately (e.g. `~/.local/share/super-home`), diff the shared files by hand and copy over only what you approve. Only git merge/cherry-pick need shared history.

Keep the `super-home` template checkout clean: no personal commits, private data or workspace pushes. Your `decisions` mod `toolDir` points at `<workspace>/tools/decisions`, your workspace's own copy, not the template checkout.
