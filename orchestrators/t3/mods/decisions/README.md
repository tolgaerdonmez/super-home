# Decisions (Optional)

Optional T3 Code mod that displays open decision cards from `tools/decisions/` inside the sidebar, right panel, modal focus view, message cards, and composer line.

`superagents` does **not** depend on this mod.

## Configuration

Stored in `~/.t3-forge/data/decisions/settings.json`:

```json
{
  "home": "/absolute/path/to/your-home",
  "toolDir": "/absolute/path/to/super-home/tools/decisions",
  "page": "http://127.0.0.1:4390",
  "start": true
}
```

## Permissions (`uses`)

- `open-thread`: opens the thread that asked a question.
- `open-link`: opens external/document links attached to a decision card.
- `writing-box`: lets you answer a question directly in T3 Code's composer.
- `show-itself`: unfolds the composer line briefly when a new decision arrives.
