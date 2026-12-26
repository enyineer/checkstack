---
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
---

Report monitoring trouble as problems, each with an evidence renderer and a per-kind read gate.

- `anomaly.metric-anomaly`: one problem per system, environment, check, metric and anomaly kind. Readable with the anomaly feed rule AND read access to the system. Replaces the direct anomaly notifications; suppressing closes the problem and unsuppressing reopens it. Recovery 10 min.
- `slo.breach`: one problem per objective, opened when the error budget is used up, recovery 1 h. New **SLO breached** alert type about the objective's system. Deleting an objective deletes its problems.
- `satellite.offline`: one problem per satellite, recovery 2 min; satellite readers are told without a follow. Replaces the connect and disconnect notifications (a flapping link now sends one "flapping" message).
- `logstream.error-spike` and `tracestream.error-spike` (quiet close after 15 min) and `metricstream.scrape-failing` (closes 5 min after a successful scrape), with new `<plugin>.stream-alerts` alert types about the stream's linked systems.
