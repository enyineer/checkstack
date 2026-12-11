---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/healthcheck-frontend": patch
---

One status per system everywhere. `resolveSystemStatus` (triage-common) resolves a system's status as the worst of its triage issue verdict (failing checks, breaching SLOs, open major and critical incidents, ...; minor incidents are neutral) and its measured health, and the Systems list, the system page header and environment subline, and the wall all use it. The Systems list now shows a system with passing checks but a major incident or breaching SLO as down and sorts worst first; a system without checks or issues reads "No data" instead of a false "Up". The environment subline folds issues into each environment, so it no longer contradicts the header. The Checks card reads "N of M checks up".

Upgrade notes (not a breaking change to any package API):
- a system with no checks and no issues shows "No data" in its page header (it showed "Up").
