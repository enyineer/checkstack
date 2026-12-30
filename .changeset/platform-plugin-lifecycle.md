---
"@checkstack/backend": patch
"@checkstack/common": patch
---

Make plugin install, upgrade and uninstall safe across instances.

- A failed write to the plugin event history no longer fails an install or removes the stored package of an installed plugin.
- An uninstall stops with CSP720, before deleting anything, when a server did not unload the plugin in time.
- Each instance serves a plugin's frontend files from the version it runs.
