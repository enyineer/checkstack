---
"@checkstack/healthcheck-common": major
---

@checkstack/healthcheck-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/healthcheck-common/host`, which is for the platform only: `isUnresolvedConfigSecret`, `strategyCategoryProblem`.
- No longer exported, because no plugin used them: `ASSERTION_ACTUAL_MAX_LENGTH`, `BUILT_IN_RESULT_VIEWER_IDS`, `HEALTHCHECK_SIGNAL_SOURCE_ID`, `HEALTH_STATUS_COLUMNS`, `LeanRun`, `MAX_HEARTBEAT_WINDOW_MS`, `RUN_TIMING_PHASE_LABELS`, `RUN_TIMING_PHASE_ORDER`, `RunTimings`, `RunTimingsSchema`, `STRATEGY_CATEGORY_META`, `bucketValue`, `checkKind`, `checkToSeries`, `collectorItemLabels`, `describeRetention`, `diagramMatchesStrategy`, `everyInterval`, `isEnvSliceEffective`, `isSecretReference`, `itemEntries`, `metricUnit`, `omissionTileText`, `orderedCollectorEntries`, `outcomeState`, `resolveSystemRowStatus`, `runsLocally`, `selectEffectiveEnvKeys`, `selectorForSource`, `systemRowDetail`, `systemRowLabel`, `typedRuleValue`.
- Read whether a stored secret is set with `isHealthcheckSecretMarker`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
