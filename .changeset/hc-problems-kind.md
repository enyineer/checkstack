---
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend": major
"@checkstack/healthcheck-frontend": minor
---

Health checks are the first problem kind. A failing check opens one problem per check x system x environment (an env-less run is its own problem; the system rollup never opens one), and every failure and recovery notification goes through the problems outbox, idempotent and linking to the `/problems/:id` permalink. The problem page shows the failing run, each collector's error and failed assertions, then (at open) next to now.

The dead "healthy after N successes" threshold is replaced by a per-assignment recovery time: Automatic (twice the interval, between 2 and 30 minutes) or Custom (1 minute to 24 hours), in the editor's Thresholds panel, GitOps (`recoverySeconds`), `associateSystem` / `createAndAssign` and `healthcheck.propose` (validated in the dry run).

Existing installs: migration 0025 adds `system_health_checks.recovery_seconds`, turns a stored `healthy.minSuccessCount` of N >= 2 (consecutive mode) into (N - 1) x interval seconds clamped to 60..86400 and rewrites stored thresholds to version 2 without the `healthy` block. Follows of health checks and systems keep working unchanged (same alert type and targets). Notifications are now sent per problem: a check flipping inside its recovery time no longer sends a message per flip.

BREAKING CHANGES:
- `healthy` is removed from `ConsecutiveThresholdsSchema` and `DEFAULT_STATE_THRESHOLDS`. Use the assignment's `recoverySeconds` instead; stored configs are migrated.
- `getSystemAssociations` and `getConfigurationAssignments` return `recoverySeconds` (null = Automatic).
- The direct health-state notification path (`notifyStateChange`, `notification-policy`, `health-notification-content`) is removed; health-check messages come from the problems platform. Maintenance and incident silencing now apply through problems mute sources.
- The health status cache keys env-less slices as `status:<system>:none` and the rollup as `status:<system>:all`, so the two can no longer collide.
