---
"@checkstack/healthcheck-backend": patch
"@checkstack/anomaly-backend": patch
---

GitOps manifests remove what they no longer list:

- A `Healthcheck` without `collectors` now loses the collectors it had, together with their rules. Before, the old collectors kept running.
- `healthchecks: []` on a `System` unassigns every check, as the reference already said. Leaving `healthchecks` out still keeps the assignments as they are.
- `anomaly` on a `System` works the same way: exceptions that are no longer listed are removed, and `anomaly: []` removes them all. If you set an exception in the UI for a system whose manifest has an `anomaly` list, add it to that list.
