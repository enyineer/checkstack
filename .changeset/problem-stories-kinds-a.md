---
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-frontend": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-frontend": minor
"@checkstack/logstream-backend": major
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-backend": major
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-backend": major
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/telemetry-backend": major
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/problems-backend": patch
"@checkstack/test-utils-frontend": patch
---

Problem stories for the metric anomaly, SLO breach, log error spike, trace error spike, metric scrape failing and telemetry source failing kinds: a plain-language headline naming the real subject, findings grouped by symptom, facts with units, and links resolved by the owning frontend plugins (catalog, anomaly, slo, logstream, tracestream, metricstream, telemetry), hidden when the viewer cannot read the target. The telemetry evidence shows the source type's display name (new `telemetrySourceType` display-name namespace), and the anomaly evidence shows the metric's name instead of its collector path.

BREAKING CHANGES:

- `@checkstack/logstream-backend`: `logSpikeProblemReport` requires `linkedSystemIds`; pass the ids of the systems the stream is linked to.
- `@checkstack/tracestream-backend`: `traceSpikeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
- `@checkstack/metricstream-backend`: `scrapeProblemReport` requires `systemIds`; pass the ids of the systems the stream is linked to.
- `@checkstack/telemetry-backend`: `TelemetrySourceProblemRow` requires `sourceTypeName`; pass the source type's display name, or null.
