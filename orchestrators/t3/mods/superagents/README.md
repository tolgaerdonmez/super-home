# Superagents

A standalone [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge) mod for T3 Code (v2.0.3). It groups worker threads under their superagent in T3 Code's sidebar, draws each superagent as a small status figure, and adds a phone start page. It works **without** a decision inbox and has no button at the bottom of the desktop sidebar.

![Superagents in T3 Code: grouped superagent and worker rows with figures beside a chat answer and a decisions card.](../../../../docs/pictures/superagents-desktop.png)

The chat card and line above the composer in this screenshot come from the optional [Decisions mod](../decisions/README.md).

## What you get

- **Sidebar thread list.** Workers listed in `<home>/agents/<name>/threads.json` (and, by default, child threads with T3 Code `parent` metadata) appear under their superagent. A row summarizes worker states in words, can fold its workers, and offers `Show`, `Sort` and `Customize…` in the filter menu. Move a superagent with drag or `Alt+↑`/`Alt+↓` to keep your own order.
- **Number jumps.** **⌘1…⌘9** (Ctrl+1…9 elsewhere, or whatever T3 Code binds for **Thread: Jump: 1…9**) open the superagents' own threads in the order the list shows them. Drafts, workers and other threads are skipped; a number with no superagent falls back to T3 Code's own jump, and the jump hints match.
- **Status figures.** Every superagent gets a figure whose pose shows how it stands: working, waiting for you, failed, idle, or watching while its workers work. It appears in the thread list and beside the latest assistant answer in the superagent's chat. Signs, colors, movement and visibility can be changed per superagent.
- **Phone start page (`start`).** A yard of walking figures shows each superagent with its state, open decisions (when enabled) and waiting workers. On a phone it opens as a start page; tap a figure for its sheet with **Open chat**, decisions and workers. On desktop the mod has no sidebar button; the thread list and **Customize… → Superagents** are its places.
- **Settings (`settings`).** The **Superagents** and **Workers** tabs lay out each row by dragging or arrow keys between Top, Middle, Bottom and Hidden, with compact/normal/roomy density. **Figures** controls movement and figure assignment. **Setup** holds the home folder, decision-inbox mode, parent grouping and onboarding prompt.
- **Setup screen.** If `home` is missing or has no `agents/` folder, the **Setup** tab (opened from **Customize… → Superagents**; it opens Setup automatically in that state) and the phone start page show the onboarding prompt ready to copy into a T3 Code chat.

| Customize dialog (Setup tab holds home folder, decisions and onboarding prompt) |
| --- |
| ![Customize dialog with row layout lanes](../../../../docs/pictures/superagents-settings.png) |

<p><img src="../../../../docs/pictures/superagents-mobile.png" alt="Superagents start page on a phone with status figures" width="300"></p>

## Keyboard shortcuts

**⌘1…⌘9** (Ctrl+1…9 elsewhere, or whatever T3 Code binds for **Thread: Jump: 1…9**) open the superagent threads in the order the list draws them. Drafts, workers and other threads are skipped; a number past the last superagent falls back to T3 Code's own jump. While the modifier is held, only the superagent rows show their shortcut hint.

Needs a `t3-forge` host that reads a list mod's `jumps` (the next release after 0.2.0). On an older host the mod works as before and T3 Code keeps its own jumps.

## Works without a decision inbox

Superagents does **not** require the optional [Decisions mod](../decisions/README.md) or `tools/decisions/`.

The `decisions` setting is `"auto"` (default), `true`, or `false`. `"auto"` turns decision support on only when `<home>/tools/decisions/` or an `agents/*/decisions/` folder exists. When active, the phone start page and its sheet show decision counts and link to the Decisions mod when it is installed. With it off, every other feature works the same.

## Places

| Place | File | Purpose |
| --- | --- | --- |
| `list` | `threads.js` | Sidebar rows for superagents and their workers |
| `beside` | `beside.js` | Figure beside the latest answer in a superagent's chat |
| `start` | `yard.html` | Phone start page with the figure yard (on desktop it is not a sidebar button) |
| `settings` | `settings.html` | Row layout, figures and setup tabs (from **Customize…**) |

## Permissions (`uses`)

- `threads`: reads thread titles, states, projects, timestamps and `parent` metadata to group workers and draw live status.
- `open-thread`: opens the selected superagent or worker thread from the phone start page and its sheet.
- `open-mods`: opens the optional Decisions mod page from the phone start page or its sheet.

## Install

Install the mod with [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge) (run in the `t3-forge` checkout):

```sh
node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/superagents --json
```

Or let a coding agent set up the whole workspace. Paste this into a T3 Code chat:

> Set up Superagents for me using `https://github.com/tolgaerdonmez/super-home` as the template.
> Read `docs/for-agents.md` and `docs/ONBOARDING.md` in that repo first.
> Create my own private workspace repo for it at a path like `~/my-home`, separate from the template checkout (don't work inside the super-home clone), and set it up so I can pull future super-home updates into my workspace.
> Ask me the short setup questions in this chat before creating folders or changing T3 Code settings, then install and verify everything so the Superagents mod in T3 Code shows my first superagent.

For local development, add `/absolute/path/to/super-home/orchestrators/t3/mods` to `folders` in `~/.t3-forge/config.json` instead. See [UPGRADING.md](../../../../docs/UPGRADING.md) for updates.

## Settings and data

Runtime configuration lives in `~/.t3-forge/data/superagents/settings.json` (or `$T3_FORGE_HOME/data/superagents/settings.json`):

```json
{
  "home": "/absolute/path/to/your-workspace",
  "decisions": "auto",
  "autoGroupByParent": true,
  "onboarded": true
}
```

- `home`: absolute path to your private workspace folder with `agents/` (not a `super-home` template checkout). A missing or invalid path opens the setup screen in the Setup tab (and on the phone start page). The optional `.superhome.json` marker is shown as found/missing in Setup.
- `decisions`: `"auto"` (default), `true`, or `false` — see above. Never required.
- `autoGroupByParent`: `true` (default) groups child threads launched by a superagent using T3 Code's `parent` metadata, even without post-tool hooks.
- `onboarded`: boolean recorded when guided setup has run; it does not change grouping.

The mod also keeps UI preferences in the same data folder: `rows.json` (row layout and density), `figures.json` (figure switches, movement and assigned looks) and `order.json` (your superagent order).

User records stay in the home folder and are read-only to the mod:

- `<home>/agents/<name>/threads.json` — `active.id` (`t3:<threadId>`), `workers`, `settled`.
- `<home>/agents/<name>/decisions/*.json` — open decisions shown when decision support is active. See [tools/decisions/README.md](../../../../tools/decisions/README.md).

## Docs and license

- [Root README](../../../../README.md)
- [Architecture](../../../../docs/ARCHITECTURE.md) · [Upgrading](../../../../docs/UPGRADING.md) · [Onboarding](../../../../docs/ONBOARDING.md) · [For agents](../../../../docs/for-agents.md)

MIT — see [LICENSE](../../../../LICENSE).
