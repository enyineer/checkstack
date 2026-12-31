---
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
---

A health check or SLO that is private to a team stays hidden in more places from people who are not on that team: the status panels of a shared wall link, the current state and the recent activity on a system's page (also when the assistant reads them), and the failing checks on Home. The status of the system still counts every check.

The recent activity of a system no longer names health checks that were deleted, because it is no longer known who was allowed to see them. It says "a check that no longer exists" instead.
