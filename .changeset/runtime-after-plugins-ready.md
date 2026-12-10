---
"@checkstack/backend": patch
---

A plugin installed at runtime now runs its `afterPluginsReady` callback, with the same context as at boot (`onHook`, `emitHook`, `initResult`, clients and database). Its hook subscriptions are tracked, so uninstalling removes them, and jobs and user-deleted handlers registered there start right away. Before, a runtime-installed plugin never got this phase, so anything it wired up there only worked after a restart.
