---
"@checkstack/backend-api": minor
---

Shutdown hooks accept `phase: "quiesce"` (runs after the server stops listening and before the request drain, to stop intake or end long-lived streams). New `runOnce` helper to share one idempotent stop function between a shutdown hook and a cleanup handler, and `trackSubprocess` / `killTrackedSubprocesses` so script sandbox children are killed when the process exits. `WsConnection.close` takes an optional close code and reason. The ESM and shell script runners now track their child processes.
