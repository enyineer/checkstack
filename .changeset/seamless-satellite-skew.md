---
"@checkstack/satellite-backend-api": minor
"@checkstack/satellite-backend": patch
"@checkstack/satellite": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/telemetry-backend": patch
---

Satellites and the core can be updated in any order. A satellite on 0.x names its log, metric, trace and scrape channels differently, and an updated core dropped what it sent. The core now understands an old satellite and answers in its terms, and an updated satellite does the same with an old core.

A capability handler declares the old name with `preVersioningKind`. A capability that is new in 1.0 needs none.
