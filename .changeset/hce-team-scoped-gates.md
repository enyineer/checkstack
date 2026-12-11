---
"@checkstack/gitops-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/dashboard-frontend": patch
---

Fix the health check pages for a team-scoped user with no role.

- Provenance locks, environment labels and secret names now query through the gate, so a team user no longer hits a 403 on every page.
- The health checks list, landing stat, dependency panels and dashboard badges read status through the system-scoped procedure gate instead of the global status rule, so a team user sees status and system counts.
- After "Save and start" the Test panel keeps the chosen "Test as" system.
- "Test now" is disabled with a reason on a check you can only view.
- The read-only banner no longer tells you to ask your own team.
