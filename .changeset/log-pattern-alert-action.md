---
"@checkstack/logstream-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": patch
---

Add "Alert when this pattern appears" to the Signals Logs tab (the Top patterns table and the "Linked to the selected pattern" panel) and to each row of a stream's Patterns tab. The dialog prefills the pattern, stream and a threshold and window suggested from the pattern's severity, validates the draft with `healthcheck.validateConfiguration` (the same validation `healthcheck.propose` uses), shows a summary for you to confirm, then creates the health check (logstream strategy plus pattern-occurrence collector) with `healthcheck.createAndAssign` and links to it. The panel also lists the alerts that already watch the selected pattern. The action is gated on the health-check create capability and on managing the target system. `PATTERN_OCCURRENCE_COLLECTOR_ID` now lives in `@checkstack/logstream-common` (still re-exported by the backend). `PatternsTab` takes a new required `streamName` prop.
