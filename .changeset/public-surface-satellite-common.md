---
"@checkstack/satellite-common": major
---

@checkstack/satellite-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/satellite-common/host`, which is for the platform only: `RECONNECT_BASE_MS`, `RECONNECT_MAX_MS`, `RESULT_BUFFER_CAPACITY`, `TELEMETRY_ACK_TIMEOUT_MS`, `TELEMETRY_BATCH_MAX_BYTES`, `TELEMETRY_BATCH_MAX_ITEMS`, `TELEMETRY_MAX_INFLIGHT`, `TELEMETRY_PUMP_INTERVAL_MS`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
