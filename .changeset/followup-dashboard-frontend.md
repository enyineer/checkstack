---
"@checkstack/dashboard-frontend": major
---

The System health section reads `triage.getIssues` once instead of fanning out to every plugin in the browser.

BREAKING CHANGES:
- The System health section no longer renders `SystemSignalsSlot`; fillers of that slot no longer feed the dashboard. Contribute a triage issue source instead.
