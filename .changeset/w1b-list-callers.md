---
"@checkstack/about-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/integration-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
---

Lists name what they hold, so a search or filter without a match says "No incidents match" and offers "Clear filters" instead of claiming that there are none yet. Lists without a row no longer show a search box. A system filter that hides every incident or maintenance window can be removed from the same place, and the view switch of the on-call alerts sits above the list it changes. An SLO that no longer exists says "SLO not found".
