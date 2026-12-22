---
"@checkstack/queue-api": major
"@checkstack/queue-bullmq-backend": major
"@checkstack/queue-memory-backend": major
"@checkstack/backend-api": major
"@checkstack/test-utils-backend": major
"@checkstack/automation-backend-api": major
"@checkstack/backend": minor
"@checkstack/scripts": minor
"@checkstack/automation-backend": minor
"@checkstack/problems-backend": minor
"@checkstack/oncall-backend": minor
"@checkstack/voice-backend": minor
"@checkstack/notification-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/maintenance-common": minor
"@checkstack/slo-backend": minor
"@checkstack/integration-jira-backend": minor
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/ai-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/healthcheck-push-backend": patch
---

Nobody is told about the past after a downtime or an upgrade.

Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

BREAKING CHANGES:

- `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
- A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
- Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.
