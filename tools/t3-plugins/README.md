# T3 Code mod tools

Test and check helpers for the mods in `orchestrators/t3/mods/`.

```sh
tools/t3-plugins/run check superagents   # runs t3-forge's check on the mod
tools/t3-plugins/run test                # Playwright suite against an isolated copy
```

Set `T3_FORGE_DIR` if your `t3-forge` checkout is not at `~/.t3-forge/t3-forge` or `../t3-plugins`.
