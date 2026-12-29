---
"@checkstack/catalog-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dashboards-backend-api": patch
---

Search finds systems in large catalogs, and wall links respect private objects.

- The search palette lists systems on instances with more than 500 matching systems. It reads matches from the database page by page instead of the whole table.
- The home page reports an error when it cannot check which systems you can see. It no longer says that there are no problems.
- A dashboard wall link shows only what its creator can open. Objects that are private to a team its creator is not in are left out.
- A short outage of the sign-in service no longer revokes a wall link. The wall shows that the dashboard is unavailable and recovers on its own.
