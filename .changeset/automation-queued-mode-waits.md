---
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": minor
---

Automations in mode `queued` ("Wait, then run") now wait. Before, a new event started a run at once, side by side with the running one, up to `max_runs`, and every event above that was dropped without a trace.

- One run at a time per automation, or per system or incident with `concurrency_scope: context_key`. New events wait and start in the order they arrived, also across restarts and with several instances.
- `max_runs` applies to `parallel` only. Stored `queued` automations need no change: they run one at a time from the upgrade on. Use `parallel` if you want runs side by side.
- A waiting run is listed as "Waiting for the run before it" (run status `pending`, with `queuedAt`) and can be canceled. Turning the automation off cancels what waits.
- At most 100 runs wait per group and 1000 per automation. Events beyond that are counted, and one skipped run with the reason records each filled queue.
- An automation page now says how many events were skipped while a run was active (mode `single`, the `parallel` limit or a full queue) and when the last one arrived. The same is `skippedEvents` in the API and for the assistant. The count starts over when the run settings change.
- The notice after the upgrade names this change on instances that have a `queued` automation with a limit above 1.
