---
"@checkstack/logstream-common": major
---

@checkstack/logstream-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/logstream-common/host`, which is for the platform only: `syslogToIngestedLine`.
- No longer exported, because no plugin used them: `BOUNDED_REPEAT_LIMIT`, `CHECKSTACK_SD_ID_PREFIX`, `LeanLogEvent`, `LeanLogPattern`, `MAX_EXTRACTED_TRACE_ID_LENGTH`, `MAX_FUTURE_SKEW_MS`, `MAX_PAST_LAG_MS`, `MAX_SEVERITY_VALUE_MAP_ENTRIES`, `MAX_SYSLOG_FRAME_BYTES`, `MAX_UNBOUNDED_QUANTIFIERS`, `RegexSafetyVerdict`, `SYSLOG_SEVERITY_NAMES`, `SatelliteLogBatchSchema`, `TRACE_EXTRACTION_BODY_SLICE`, `WALL_TOP_PATTERN_COUNT`, `assessRegexSafety`, `bandFromLevelName`, `bandFromSyslogPri`, `bandFromSyslogSeverity`, `bodyToString`, `isLogstreamToken`, `patternVolumeSummaryFrame`, `shortStreamId`, `syslogSeverityName`, `watchesPattern`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
