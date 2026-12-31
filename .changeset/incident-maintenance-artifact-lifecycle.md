---
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
---

The incident and maintenance window automation artifacts close on their own: an incident artifact when the incident is resolved or deleted, a maintenance window artifact when the window completes, is cancelled or is deleted (`closesWhen`). A `find_artifact` step for open ones then returns only work that is still open.
