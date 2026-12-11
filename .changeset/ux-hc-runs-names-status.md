---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
---

Health check runs name what they belong to, and a saved check shows its status.

- The Runs list shows "Health check" and "System" columns with names (linked) instead of "System ID" and "Configuration ID" UUIDs, on desktop and mobile.
- A run history page is titled with the check's name, says which system it is on, and its breadcrumbs show the system and check names. "Back to All History" is now "Back to the health check".
- `getDetailedHistory` returns each run's `configurationName` (additive).
- A saved check's page opens with a Status panel: the status on each system it runs on (per environment), the last run, a link to that system's runs, the latest runs and "All runs". It updates live, so the first run after "Save and start" appears without a reload.
- New route `/health-checks/:configId/runs` (`healthcheck.checkRuns`, below the check in the breadcrumbs): every run of one check across its systems.
