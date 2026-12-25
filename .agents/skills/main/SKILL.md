---
name: main
description: Make this thread the main superagent. Only the user starts this.
argument-hint: "[takeover]"
disable-model-invocation: true
---

Run this from the home repo root, adding `--takeover` only if the user wrote "takeover":

    python3 hooks/home.py claim main

- **CLAIMED:** the output holds your role, rules and state. Follow it from now on. Check every open task as your role describes, then give the user a short status.
- **REFUSED:** another thread is the active superagent. Tell the user which one and that `/main takeover` replaces it. Then stop: do not act as the superagent, and never take over on your own.
