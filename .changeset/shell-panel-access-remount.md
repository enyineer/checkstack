---
"@checkstack/frontend": patch
---

Fix a crash on first load: the right-panel toggle, shortcut and panel now remount when the auth plugin replaces the default access API, so the shell no longer fails with "Rendered more hooks than during the previous render".
