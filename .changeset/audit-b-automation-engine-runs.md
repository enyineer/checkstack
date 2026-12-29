---
"@checkstack/automation-backend": minor
"@checkstack/automation-backend-api": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-backend-api": minor
---

Make automation runs reliable.

- The modes work as documented while a run is executing: `single` skips the new event, `restart` stops the old run, and `parallel` runs side by side. Events no longer wait behind a long run, and many events at once no longer block each other.
- Canceling a run stops it before its next step, and it stays canceled.
- A step that takes longer than a minute is no longer executed a second time. When an instance stops, another one continues the run.
- A delay or a wait works everywhere: in the `else` of a choice, in a loop with `until`, and with variables that were set in the same iteration. A wake-up that arrives at the wrong moment is no longer lost.
- A `for:` duration can be a template, ends when the state it waits on ends, and keeps counting when a degraded system goes down. The wait of the "System health degraded" trigger also ends when the checks of the system are paused or removed, so nothing is opened for a system that nothing measures.
- A short outage while an event, an outcome or a duration is handled no longer loses the event. A condition or filter that cannot be evaluated leaves a failed run with the reason.
- A step that reports when to try again is executed again, up to three times.

An entity trigger can declare `stillHolds`, which says whether what it reported is still true. `isDownHealthStatus` from `@checkstack/healthcheck-backend-api` says whether a health status is an outage.
