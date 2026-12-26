---
"@checkstack/slo-backend": minor
"@checkstack/slo-common": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/anomaly-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/logstream-backend": minor
"@checkstack/metricstream-backend": minor
"@checkstack/tracestream-backend": minor
"@checkstack/automation-backend": minor
---

Contribute triage issue sources instead of ai-backend system-signal contributors. SLOs (gated per objective), incidents (gated per incident; severity critical/major/minor maps to critical/error/info), maintenances (info, gated per window), anomalies (one per field), dependencies (one per affected upstream), log/metric/trace streams (spikes, scrape failures, series caps and error spikes, gated per stream) and failed automation runs (last hour, cleared by a later success, gated per automation) each report their own issues. Incidents, maintenances and automations also contribute "My tasks" for the people who can manage them: incidents without an update for an hour, maintenances starting within 24 hours, and automations that failed in the last 24 hours. `slo-common` now exports `deriveSloSignal`. The ai-backend dependency was removed from the slo, anomaly and dependency backends.

State and scale: every source derives from the plugin's existing Postgres tables (no new tables or migrations) and triage caches the result on the shared platform cache. Automation issues are not change-notified, so they refresh within the 15 s cache TTL.
