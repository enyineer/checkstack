---
"@checkstack/telemetry-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/satellite": patch
"@checkstack/satellite-frontend": patch
---

Telemetry sources recover and report their state reliably.

- A scrape ends with its time limit even when the target stalls in the middle of its answer, and one slow source no longer takes all workers.
- Quick changes to a syslog source no longer leave an old listener behind. A listener that could not start is tried again every minute, and its failure is cleared once it runs.
- Sources whose type verifies deliveries with its own function accept their deliveries.
- Deleting a satellite marks the telemetry sources that ran on it as failing, instead of letting them stop silently. Sources of satellites that were deleted before the update are marked at the next start.
