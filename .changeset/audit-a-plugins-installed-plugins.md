---
"@checkstack/backend": patch
---

Two fixes for plugins you installed yourself:

- A plugin whose tables have the same name as tables of Checkstack no longer takes those tables over when it is installed.
- A plugin that waits for another plugin is tried again when the plugins on that server change, not every 30 seconds. This saves memory, downloads and repeated errors in the log.
