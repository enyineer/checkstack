---
"@checkstack/automation-backend": minor
"@checkstack/automation-backend-api": major
"@checkstack/anomaly-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/notification-backend": patch
---

Prepare the listeners and workers for a queue that retries and delivers to every pod.

- An event that is delivered twice starts an automation once, and counts once in a trigger window.
- Cron and interval triggers follow their automation as soon as it is saved, enabled, disabled or deleted, without a restart. A tick starts only the automation it belongs to (it started every enabled automation with the same kind of time trigger), and a pod that shuts down no longer cancels the schedules of the others. Existing schedules are kept.
- One automation with an invalid time trigger no longer keeps the platform from starting.
- A check result is evaluated for anomalies by one pod instead of all of them.
- On-call: a failed problem lookup no longer drops the page, and a page whose pod died before anyone was notified is notified when the event is delivered again.
- On-call: two people who press "escalate" at the same moment move the page on once. Before, both presses could count when the clocks of two pods differed.

BREAKING CHANGES:

- `onEntityChanged` requires `delivery`, and a work-queue handler that throws is retried. Name the mode, and make the handler idempotent.
- The teardown a trigger's `setup` returns gets `{ reason }`. Leave shared state alone when it is `"shutdown"`, and release it when it is `"removed"`.
- A trigger's `setup` runs again when its automation changes, and `fire` starts a run of that automation only. Make `setup` idempotent.
