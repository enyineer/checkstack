---
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/tracestream-frontend": patch
"@checkstack/ui": patch
---

The limits of a trace stream hold, and very large traces open.

- "Steps per trace" counts all deliveries of a trace, not each one alone. The first step is always kept.
- Numbers of services and operations above their limits are counted together as "(other)", so totals stay exact and storage stays bounded. A check on one operation above the limit reads no data; raise the limit to see it on its own.
- `getTrace` returns a bounded number of steps, with the first step and failed steps first, and says so in `spanLimit`. The trace view shows a note.
- The waterfall draws traces of any depth.
