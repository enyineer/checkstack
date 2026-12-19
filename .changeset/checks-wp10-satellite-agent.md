---
"@checkstack/satellite": minor
---

The satellite agent reports which health-check strategies its host can run (for example whether it has a browser) in `authenticate` and every `heartbeat`, independent of the capability flags: reporting it does not switch the telemetry client on. A strategy whose `readiness()` throws is reported not ready with the error as the reason.
