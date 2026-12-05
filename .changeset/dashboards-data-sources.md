---
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/tracestream-frontend": minor
---

Contribute system-dashboard data sources: health check metrics (latency avg/p95/min/max, success rate, run count, failures) and health check status, SLO status/availability/error budget, metric stream series (label filters, aggregation incl. counter rate, group-by), log stream events/volume/patterns, and trace stream throughput/errors/error rate/latency/recent traces. Each runs through the plugin's own RPC client as the viewing user and scopes its pickers to the dashboard's system.
