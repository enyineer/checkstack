---
"@checkstack/ai-common": minor
"@checkstack/automation-common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/dashboards-common": minor
"@checkstack/logstream-common": minor
"@checkstack/catalog-common": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/catalog-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/scripts": patch
---

The single-procedure AI write tools of catalog, incident, maintenance, healthcheck and automation (create/update/delete system, group, environment, incident, maintenance, health check, automation and so on) are now generated from each procedure's `ai` declaration instead of hand-written. Tool names and effects are unchanged (guarded by `scripts/fixtures/ai-tool-names.json`); the generated tools return the procedure's own output and take their access rules from the contract. Hand-written tools remain for the cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`, ...). The workflow tools' names come from new typed `AiToolRef`s exported from `*-common` (`healthcheckAiTools`, `automationAiTools`, `dashboardsAiTools`, `logstreamAiTools`, `aiMemoryTools`). The scaffolded contract no longer sets `operationType`.
