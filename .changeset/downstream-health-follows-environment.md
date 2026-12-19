---
"@checkstack/dependency-backend": patch
---

`catalog.getSystemSituation` now reads the downstream systems' check health for the situation's environment (the environment slice, else the rollup), so downstream rows agree with the triage verdict overlay in an environment-scoped view. dependency-backend still never reads triage.
