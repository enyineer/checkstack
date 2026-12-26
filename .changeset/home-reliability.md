---
"@checkstack/slo-frontend": minor
---

Add a "Reliability" section to Home (lower band, hideable): the SLOs of the systems in view by remaining error budget with a burn arrow, recurring problems of the last 7 days and the next two maintenance windows, with a "Create SLO" prompt when there are none. Each part is left out when you cannot read it and says "Couldn't load" with a Retry when it fails. Depends on `@checkstack/maintenance-common` and `@checkstack/triage-common`.
