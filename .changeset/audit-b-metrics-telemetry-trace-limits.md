---
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": patch
"@checkstack/ui": patch
---

The limits of a trace stream hold, and very large traces open.

- "Steps to keep per trace" holds over all deliveries of a trace, not for each one alone. The first step and the first failed step are always kept. Steps above the limit are not stored, but still count in the charts, the error state of the trace and the health checks.
- Numbers of services and operations above their limits are counted together as "(other)", so totals stay exact and storage stays bounded. A check on one operation above the limit reads no data; raise the limit to see it on its own.
- `getTrace` returns a bounded number of steps, with the first step and failed steps first. `spanLimit` says how many when the trace had more, and the trace view shows a note.
- The waterfall draws traces of any depth.
