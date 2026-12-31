---
"@checkstack/anomaly-backend": patch
"@checkstack/anomaly-common": patch
"@checkstack/triage-common": patch
"@checkstack/healthcheck-backend": patch
---

The anomaly and health status triage sources gate team-only callers on READ access to the system, so a team role on a system reveals its anomalies and status issues. Contract comments describe the Responder role for suppress and acknowledge.
