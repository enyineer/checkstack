---
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
"@checkstack/test-utils-frontend": minor
"@checkstack/anomaly-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/integration-webhook-frontend": patch
---

The "SLO breached" problem records the measured availability over the window in its evidence (optional, so problems opened earlier still render) and its summary, and the problem page shows it next to the target. `renderProblemEvidence` in `@checkstack/test-utils-frontend` renders a problem kind's evidence renderer the way the problem page does; every kind's renderer now has a test, and a repository guard fails when a kind has no renderer, the renderer is not registered or it has no test.
