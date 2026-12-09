---
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-frontend": minor
---

Signals explorer follow-ups and Porcelain stream pages.

- Logs tab: selecting a pattern opens a "Linked to the selected pattern" panel (a sample trace and its other log lines, the stream's linked systems, a link to their metrics), using one read per kind for the selected pattern.
- Signals tabs show counts (readable streams, red when some had errors or dropped series in the last 24 hours) from the batched stream summaries. `SignalsExplorerTabMetadata.useTabCount` is new and optional.
- Tabs no longer load the full stream list and catalog system list up front: `SignalsExplorerTabContext.pickerKey`, `needsFilterOptions` and `mergeStreamOptions` load them while a stream or system is being picked (or when the URL already filters on one).
- logstream-backend: `getSeverityBucketsAcrossStreams` runs a constant number of grouped queries (`readSeverityBucketsForStreams`, planned by `planSeverityReads`) instead of one read per stream.
- Stream detail pages and the stream settings sections (all three plugins) use the Porcelain page chrome: breadcrumb label instead of a back link, no page or tab icons, `SettingsSection` instead of cards.

Not breaking relative to 0.x (new in 1.0): `createLogMultiStreamReads` takes `storage` instead of `getSeverityBuckets`.
