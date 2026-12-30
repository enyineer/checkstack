---
"@checkstack/anomaly-common": major
"@checkstack/anomaly-backend": patch
"@checkstack/logstream-common": major
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-common": major
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-common": major
"@checkstack/tracestream-backend": patch
"@checkstack/queue-common": major
"@checkstack/queue-backend": patch
"@checkstack/queue-frontend": patch
"@checkstack/script-packages-common": major
"@checkstack/script-packages-backend": patch
---

Live updates sent to all signed-in browsers now carry only ids. Pages read the changed data through the API, which checks access.

BREAKING CHANGES:
- The anomaly `baseline_updated` and `trend_detected` signals no longer have `fieldPath`. Read the anomaly or baseline through the API.
- The log, metric and trace stream `activity` signals carry only `streamId`; `linesDelta`, `worstBand`, `datapointsDelta` and `spansDelta` are removed.
- The stream `important_event` signals no longer have `type`. Read the events through the API.
- The queue lag signal no longer has `pending` or `severity`. Call `getLagStatus`.
- The script package audit signal no longer has `lockfileHash` or `total`. Read the audit state.
