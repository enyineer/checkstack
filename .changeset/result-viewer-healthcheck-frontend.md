---
"@checkstack/healthcheck-frontend": minor
---

The run history and run detail render through the shared ResultViewer.

- The run detail leads with the verdict and the deciding rule. It can compare against the last healthy run from the same location and environment, or a run you mark. Run again shows the result next to the stored run.
- The run list filters by verdict (Passed, Degraded, Failed, Transport failure), location and rule, and shows the deciding rule on each row. Rows have stable keys and keyboard support (`j`/`k`, `x` to mark, `d` to diff). A location x time strip appears when a check runs from more than one location.
- The TLS certificate chain, DNS records and SQL result grid viewers fill the new `ResultViewerSlot`.
- The editor gains Test now: run the draft once and pick values to add rules.
- AssertionBuilder v2 keys rules by id and adds severity, optional rules and read-only groups, with operators from the field kind.
- The first-check wizard seeds the request collector's default rules.
