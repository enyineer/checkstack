---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": minor
---

The Health checks page at `/health-checks` gains Checks, Runs and Configure tabs. Checks shows each check's worst current status across its systems in the selected environment; Runs replaces the separate history page; Configure holds the platform notification defaults. The landing page shows a failing-checks count.

Upgrade notes (not a breaking change to any package API):
- `HealthCheckConfigPage` and `HealthCheckHistoryPage` are replaced by `HealthChecksPage` and `HealthCheckRunsPage`.
