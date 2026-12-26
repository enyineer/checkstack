---
"@checkstack/metricstream-common": major
---

@checkstack/metricstream-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/metricstream-common/host`, which is for the platform only: `normalizedDatapointToWire`.
- No longer exported, because no plugin used them: `AGGREGATION_TEMPORALITY`, `COUNTER_ONLY_RATIO_FIELDS`, `LeanStream`, `MAX_FUTURE_SKEW_MS`, `MAX_PAST_LAG_MS`, `MetricStreamStrategyConfig`, `MetricStreamStrategyConfigSchema`, `PromMetricType`, `bucketValues`, `completeLabelFilters`, `computeRates`, `fillBucketAxis`, `isMetricstreamToken`, `parseSampleLine`, `pinnedGroupValue`, `readAggregate`, `seriesUnit`, `shortStreamId`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
