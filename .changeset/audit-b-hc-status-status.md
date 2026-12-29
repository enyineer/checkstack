---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
---

The status of a check follows its thresholds and what is checked now.

- A check that waits for more than 100 failed runs in a row can go Down.
- The system health overview judges by the same runs as the status, so one failing environment or location among many is never missed.
- The last result of an environment that the system has left no longer keeps the system unhealthy. When a system leaves an environment, or the environment is deleted, its status, downtime and automations follow within seconds, not at its next run. The left environment itself is no longer reported as down either, so an automation that waits on that environment does not fire.
- Thresholds that can never be reached (more failures than the window holds, or more than 10,000 in a row) are refused by the API, GitOps and the AI tools, as in the editor. Stored ones keep working and are read as the highest count that can be reached.
- On databases with a time zone east of UTC, runs stored before the upgrade can lie in the future. They no longer hide newer results; they are moved to just before the next run.
