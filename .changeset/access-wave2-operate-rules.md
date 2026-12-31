---
"@checkstack/automation-common": minor
"@checkstack/integration-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/logstream-common": minor
"@checkstack/gitops-common": minor
"@checkstack/logstream-backend": minor
---

Add operate-level rules so a user can act without being able to edit:

- `automation.automation.operate`: `manualRun` and `cancelRun`.
- `integration.integration.read` / `.operate`: listing providers and connections (redacted) is read, `testConnection` is operate.
- `telemetry.source.operate`: `testSourceConfig` and `testExistingSource`; `telemetry.source-credential.manage` (admin, global) for `rotatePushToken` and `rotateWebhookSecret`.
- `gitops.provider.operate`: `triggerSync`.
- `logstream.stream.operate`: `setPatternMuted` (the AI tool requires it too).

Holders of the matching manage rule keep working because manage implies operate. Rotating an ingest credential now needs `telemetry.source-credential.manage`; a team that owns a source no longer rotates its credential by team grant alone.
