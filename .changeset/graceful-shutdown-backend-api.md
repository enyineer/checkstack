---
"@checkstack/backend-api": minor
---

Add `env.registerShutdownHook({ name, run, timeoutMs? })` so a plugin can flush buffered state and stop timers when the backend shuts down on SIGTERM/SIGINT. Hooks run in reverse dependency order with a per-hook timeout and error isolation; `run` receives an `AbortSignal` and the deadline.
