---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-backend": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-frontend": minor
---

Report platform trouble as admin-only problems; holders of the read rule are told without a follow.

- `telemetry.source-failing`: opens at the third failed pull in a row, recovery 5 min or the pull interval.
- `gitops.sync-failing`: one problem per provider, recovery 15 min or the sync interval.
- `queue.lag`: checked every 60 s by a new job; warning or critical by the lag thresholds; `QUEUE_LAG_CHANGED` is broadcast when the severity changes.
- `script-packages.vulnerability`: one problem per package and advisory at or above moderate severity, closed when an audit no longer finds it. Replaces the transactional "new vulnerability" notification and its delta suppression.

Upgrade notes (not a breaking change to any package API):
- `script_package_audit_advisory.notified` is dropped (migration `0003`); the problem lifecycle de-duplicates now. Each advisory still present notifies its holders once more after the upgrade.
- `computeAuditDelta` and the `getUserIds`, `filterManagers` and `notifyUser` audit runner dependencies are removed; pass `reportFindings` instead.
