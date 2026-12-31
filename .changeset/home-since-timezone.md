---
"@checkstack/healthcheck-backend": patch
---

Home "Since" no longer reads an hour too old for a failing health check on a server whose time zone is not UTC. The failing-streak start was a raw `min(timestamp)` aggregate that bypassed Drizzle's column mapping, so the zone-less timestamp was parsed in the process time zone; it is now mapped through the column and read as UTC.
