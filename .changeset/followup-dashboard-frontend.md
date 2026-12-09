---
"@checkstack/dashboard-frontend": minor
---

The System health section reads `triage.getIssues` once instead of fanning out to every plugin in the browser.

BREAKING CHANGES:
- the section no longer renders `SystemSignalsSlot`; fillers of that slot no longer feed the dashboard.
