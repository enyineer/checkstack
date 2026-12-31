---
"@checkstack/healthcheck-common": major
"@checkstack/satellite-common": major
"@checkstack/anomaly-common": major
"@checkstack/logstream-common": major
"@checkstack/metricstream-common": major
"@checkstack/tracestream-common": major
"@checkstack/automation-common": major
"@checkstack/slo-common": major
"@checkstack/healthcheck-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/dashboard-frontend": patch
---

Live updates now say only which object changed, by id. They reach every signed-in browser, so names, results, states, event titles and measured values are no longer part of them. The dashboard's Recent activity reads names and status through the API and lists only the checks you may see. A check that runs again moves up instead of taking another line, and the line shows its current status; the response time is no longer shown.

BREAKING CHANGES:
- `HEALTH_CHECK_RUN_COMPLETED` no longer carries `systemName`, `configurationName`, `environmentName`, `status` and `latencyMs`. Read them with `getBulkSystemHealthStatus` or `getHistory`.
- `ENVIRONMENT_RESOLUTION_FAILED` no longer carries `error`. The message is in the server log.
- `SYSTEM_STATUS_CHANGED` no longer carries `previousStatus` and `newStatus`. Read the status with `getBulkSystemHealthStatus`.
- `SATELLITE_STATUS_CHANGED` no longer carries `name`, `region` and `status`. Read them with `listSatellites`.
- `ANOMALY_BASELINE_UPDATED` no longer carries `mean`, `stdDev` and `sampleCount`. Read them with `getAnomalyBaselines`.
- `ANOMALY_STATE_CHANGED` no longer carries `newState`, and `AnomalyStateChangeSchema` is removed. Read the state with `getAnomalies`.
- `LOGSTREAM_IMPORTANT_EVENT`, `METRICSTREAM_IMPORTANT_EVENT` and `TRACESTREAM_IMPORTANT_EVENT` no longer carry `title`. Read the events of the stream.
- `SLO_STATUS_CHANGED` no longer carries `budgetRemainingPercent` and `isBreaching`. Read them with `getObjective`.
- `AUTOMATION_RUN_COMPLETED` no longer carries `status` and no longer declares `errorMessage`, which was never sent. Read the run.
