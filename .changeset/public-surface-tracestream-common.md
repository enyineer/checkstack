---
"@checkstack/tracestream-common": major
---

@checkstack/tracestream-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/tracestream-common/host`, which is for the platform only: `toWireSpan`.
- No longer exported, because no plugin used them: `MAX_FUTURE_SKEW_MS`, `MAX_PAST_LAG_MS`, `MAX_SPAN_DURATION_MS`, `TRACE_WALL_SUMMARY_COLUMNS`, `buildViewTraceHref`, `isTracestreamToken`, `shortStreamId`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
