---
"@checkstack/healthcheck-backend": patch
"@checkstack/anomaly-backend": patch
---

A rolling update from 0.149.0 no longer disturbs the replicas that still run the old version. State thresholds and anomaly settings stay stored in the form those replicas read, so they keep running checks with their own thresholds, and they no longer detect anomalies with the default settings for checks where you changed or switched off detection.
