---
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/catalog-frontend": patch
---

Anomalies look the same on the system page and on the Anomalies page, and say in words what is unusual.

- The Anomalies tab of a system uses the table of the Anomalies page. Nothing overlaps on a phone, and "Mute" and "Ignore" are always visible instead of only on hover, which a touch screen does not have.
- Values have a unit and stand next to the usual value: "Response time is unusual: 720 ms, usually about 300 ms". Stored field names such as `latencyMs` and standard deviations are gone from these texts.
- The views are called Open, Possible, Ignored and History, each with one sentence that says what it lists. Open lists and counts confirmed anomalies only. Old links to a view still work.
- "2 open" in the anomaly settings of a check counts what the list behind it shows. It counted unconfirmed values too.
- "Suppress" is now "Ignore" in the app. The names in the API did not change.
- The settings of a check use plain words, fit a phone, and the button that resets a value is no longer a button inside another button.

BREAKING CHANGES: `fieldUnitOf` is no longer exported from `@checkstack/anomaly-common`. Use `formatAnomalyValue` or the new `describeAnomalyReading`.
