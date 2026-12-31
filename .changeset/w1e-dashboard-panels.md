---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
"@checkstack/tracestream-common": major
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-frontend": minor
---

Dashboard panels say what they leave out. Every data frame can carry a `notice`, and a series can stand for many (`otherCount`): panels show "9 of 14 shown, the rest is in Other.", "Newest 100 lines shown, there are older ones." or "10 of 23 patterns shown.". The time series legend grows with the panel and drops a label key that all series share, bar gauges scroll from the first row, and stat and gauge panels count what had no room. The trace view speaks of steps, fits its height to the rows and shows start times with milliseconds.

BREAKING CHANGES:
- `tracesToWallSummaryFrame` in `@checkstack/tracestream-common` needs `hasMore`.
