---
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-frontend": patch
---

A webhook source shows "Working" once it receives deliveries, instead of "No data
yet". An error without a failed run, such as a missing signing secret, is shown,
and replacing the secret or an accepted delivery ends it.
