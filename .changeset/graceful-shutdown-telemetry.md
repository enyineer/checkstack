---
"@checkstack/telemetry-backend": patch
---

Stop the syslog and watch listeners and the derive subscriptions at the start of a graceful shutdown (quiesce hook) so the log, metric and trace ingest buffers receive nothing after their final flush.
