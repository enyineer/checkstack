---
"@checkstack/telemetry-common": major
---

@checkstack/telemetry-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/telemetry-common/host`, which is for the platform only: `SatellitePullExecutor`, `SatellitePullExecutorContext`, `filterWireRecordsToSignals`, `normalizedLogRecordToWire`, `normalizedMetricPointToWire`.
- No longer exported, because no plugin used them: `MAX_SCOPED_STREAMS`, `MAX_SIGNALS_FILTER_VALUES`, `RATE_FRESHNESS_MS`, `SIGNALS_EXPLORER_BASE_PATH`, `STREAM_ACCESS_RESOURCE`, `SignalKindSchema`, `StreamReadScopeDecision`, `decideStreamReadScope`, `streamMatchesEnvironment`, `wireLogRecordToNormalized`, `wireMetricPointToNormalized`, `wireSpanToNormalized`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
