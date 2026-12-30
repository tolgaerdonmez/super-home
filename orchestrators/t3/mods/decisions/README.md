# Decisions (optional)

An optional [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge) mod for T3 Code (v1.10.3) that shows the questions only you can answer — the open decision cards in `<home>/agents/<name>/decisions/` — inside T3 Code: an inbox panel/page, a phone card deck, a focus window, cards in chat answers, and a line above the writing box.

The mod reads the same records as the [decision page and CLI](../../../../tools/decisions/README.md) and sends answers through that page's server, so both follow the same rules.

![Decisions inbox page inside T3 Code with open cards](../../../../docs/pictures/decisions-inbox.png)

## What you get

- **Inbox (`panel` / `page`).** One entry in T3 Code shows open decisions grouped by superagent. Select an option, press again to send; add a note under any option; ask the agent a question back; postpone; undo before it is applied; or **Dismiss** / **Kapat** a card with a confirmation that nothing is sent to the agent (the card closes, joined agents too, and no one wakes). Answered and postponed cards leave the open list and wait in a compact **Just answered** section to be undone, until the agent carries them out or the page opens again. On a phone the same page turns into a one-card-at-a-time deck with **Skip** and **Send the recommended**.
- **Card in a chat answer (`card`).** A decision can be rendered inline in the assistant answer that refers to it, with the same options, notes and send rules, without leaving the chat.
- **Focus window (`modal`).** Open it **in a window** for a full-screen list plus card, with `List`, `One decision` and `Large picture` looks and keyboard shortcuts (`1`–`9`, `Enter`, `E` postpone, `N` note, `Z` large, `↑`/`↓`, `Esc`). A filter bar above all three looks narrows by superagent (All, or each one with counts; opening from a thread starts with its scope), status (Waiting by default for open cards only, or All with just-answered undoable ones), priority/date (All, Urgent, Dated, Undated), and free text (question, agent/task, options, notes; Turkish letters match loosely). It shows `n of m`, keeps the current card while it matches, and offers **Clear filters** when nothing matches; dismissing a card keeps the counts and current selection coherent across all three looks. Typing in the search never triggers the answer keys.
- **Line above the composer (`line`).** Shows e.g. `4 decisions wait for you · Start`, naming an urgent question first. Press it to unfold this thread's list or start answering in T3 Code's own writing box; unfolded cards render their Markdown and HTML visuals too (static sandboxed previews).
- **New-decision notice.** A new decision can unfold above the writing box briefly; the delay is chosen in the inbox settings (`0`, `10`, `15`, `30` or `60` seconds; `0` never).

| Light theme | Focus window in T3 Code |
| --- | --- |
| ![Decisions inbox in T3 Code, light theme](../../../../docs/pictures/decisions-inbox-light.png) | ![Decisions focus window in T3 Code](../../../../docs/pictures/decisions-window.png) |

<p><img src="../../../../docs/pictures/decisions-mobile.png" alt="Decisions one-card deck on a phone" width="300"></p>

## Places

| Place | File | Purpose |
| --- | --- | --- |
| `panel` | `inbox.html` | Right-hand inbox panel (sidebar entry) |
| `page` | `inbox.html` | Full inbox page, including the phone card deck |
| `card` | `card.html` | Decision card rendered inside a chat answer |
| `modal` | `focus.html` | "Open in a window" focus view with list and look switcher |
| `line` | `line.html` | Summary line above the composer with unfolded card list |

## Permissions (`uses`)

- `open-thread`: opens the thread that asked the question.
- `open-link`: opens external links or documents attached to a decision card.
- `writing-box`: lets you answer a question directly in T3 Code's composer.
- `show-itself`: unfolds the composer line briefly when a new decision arrives.

## Install

Install the mod with [`t3-forge`](https://github.com/tolgaerdonmez/t3-forge) (run in the `t3-forge` checkout):

```sh
node cli/main.ts install https://github.com/tolgaerdonmez/super-home --folder orchestrators/t3/mods/decisions --json
```

The mod needs your workspace folder with `agents/` (the same folder the [Superagents mod](../superagents/README.md) reads, not the `super-home` template checkout). For local development, add `/absolute/path/to/super-home/orchestrators/t3/mods` to `folders` in `~/.t3-forge/config.json`.

The install waits for the user's approval: a prompt with this mod's rights (`open-thread`, `open-link`, `writing-box`, `show-itself`) appears in the T3 Code sidebar, and the user presses **Install** there. If Superagents is also installed, this is a second sidebar Install prompt with its own rights.

## Settings and records

Settings live in `~/.t3-forge/data/decisions/settings.json` (or `$T3_FORGE_HOME/data/decisions/settings.json`):

```json
{
  "home": "/absolute/path/to/your-workspace",
  "toolDir": "/absolute/path/to/your-workspace/tools/decisions",
  "page": "http://127.0.0.1:4390",
  "start": true
}
```

- `home`: home folder containing `agents/`. The mod refuses to start if that folder is missing, so a copy without settings never reaches the real inboxes.
- `toolDir`: folder with the decision page tooling (`screen/open.ts`). Defaults to `<home>/tools/decisions` when present, otherwise the template's `tools/decisions`. Point it at your workspace's own `<workspace>/tools/decisions`, not the template checkout.
- `page`: URL of the decision page server. Default `http://127.0.0.1:4390`. Its port is passed to `screen/open.ts` as `DECISIONS_PORT`, so a custom port starts the page there too; one page port serves one home.
- `start`: `true` (default) starts the decision page server through `screen/open.ts` when it is not already running, at most once every 30 seconds. Set `false` when you run the server yourself.
- `bun` must be on the PATH of the process running the `t3-forge` hub: the mod starts the page with `bun` (`screen/open.ts`), and `tools/decisions` must be installed once in your workspace with `cd <workspace>/tools/decisions && bun install --frozen-lockfile`.

The mod also keeps `show.json` (how long a new decision shows itself) and `look.json` (last focus-window look) in the same data folder.

Decision records live in `<home>/agents/<name>/decisions/<id>.json`; each file's state is derived from what it holds (`open`, `later`, `answered`, `applied`, `withdrawn`, `dismissed`). The mod does not write records itself: answers go to the decision page server, which commits them under `agents/.decisions.lock`. See [tools/decisions/README.md](../../../../tools/decisions/README.md) for the record format and rules.

## The optional CLI and web page

Your workspace's `tools/decisions/` folder provides:

- `bun tools/decisions/cli.ts` — the superagent CLI (`ask`, `answer`, `apply`, `withdraw`, `later`, `join`, …). In Claude Code workers it is available as `decisions` via the worker plugin.
- `screen/` — the standalone web page (`bun tools/decisions/screen/open.ts`, default `http://127.0.0.1:4390`), meant for the Mac and the owner's phone over Tailscale. It has the same cards, notes, pictures and full keyboard support, in its own Turkish chrome.
- `AGENT.md` — the single canonical prompt agents follow when asking and carrying out decisions (`WORKER.md` is a symlink to the same content for workers).

Set it up once per clone with `cd tools/decisions && bun install --frozen-lockfile`; full details, including the phone/Tailscale setup, are in [tools/decisions/README.md](../../../../tools/decisions/README.md).

## Relationship to Superagents

Neither mod requires the other.

- **Superagents + Decisions:** the [Superagents mod](../superagents/README.md) setting `decisions: "auto"` (default) detects `tools/decisions/` or `agents/*/decisions/`, shows decision counts in its overview/phone yard, and links to this mod's page. With Decisions enabled and a decision card in the current conversation, the composer line appears.
- **Superagents without Decisions:** its `decisions` setting can be `false`; grouping, figures and the phone start page still work.
- **Decisions without Superagents:** the inbox, focus window and line still work on their own against the same home folder.

## Docs and license

- [Root README](../../../../README.md) · [Superagents mod](../superagents/README.md)
- [Architecture](../../../../docs/ARCHITECTURE.md) · [Upgrading](../../../../docs/UPGRADING.md) · [Onboarding](../../../../docs/ONBOARDING.md)

MIT — see [LICENSE](../../../../LICENSE).

## 2.0.0: HTML visuals in T3 Code's own page

Decisions now has `"access": "full"` (`main.tsx`): `card`, `panel`, `page` and `modal` render inside T3 Code's page as native DOM so HTML visuals are rendered by T3 Code's own `HtmlRenderFrame` directly. `line` stays `line.html` (sandboxed). Cards, options, notes, Kapat/Dismiss and keyboard handling reuse `view.js`/`inbox.js`/`focus.js` (per-place instances with portals into `.html-slot` slots, no custom iframe/height/theme protocol).

Needs page modules `HtmlRenderFrame` and `ExpandedImageDialog` — a normal `t3-forge update` page build picks them up through `extrasOf` and reloads T3's window once. Standalone phone page gets caption + scriptless static copy + Open-in-T3 link.

## 2.1.0: Markdown in decision text

Question, why, option labels/details, review items, notes and thread messages render Markdown in all full-access places (`card`, `panel`, `page`, `modal`) through T3 Code's own `ChatMarkdown` component and in `line` through the shared safe renderer. Stored records and `decisions show` stay raw Markdown text; plain-text cards keep their line breaks, raw HTML is shown as text, and links keep T3's safe link handling. Needs page module `~/components/ChatMarkdown` — a normal `t3-forge update` page build picks it up through `extrasOf` and reloads T3's window once. The standalone phone page uses a small safe renderer (`tools/decisions/screen/markdown.js`): escaped text, no raw HTML or remote images, and only http(s)/mailto/tel links. `line` is a sandboxed iframe; it renders Markdown safely and shows HTML visuals as static sandboxed previews.
