---
"@checkstack/tracestream-common": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-frontend": patch
---

Trace charts and the trace search find everything that is stored.

- Hourly charts include the hours that are not rolled up yet, so the newest hours are no longer empty.
- A short time range from last week shows its data in hours when its minutes are already rolled up.
- The service and operation filters find a trace by any of its steps, not only by its first one, also after the steps are deleted. The filters stay fast on streams with many traces. Traces from before the update are found by their first step.
