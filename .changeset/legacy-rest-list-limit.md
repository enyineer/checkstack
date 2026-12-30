---
"@checkstack/backend-api": patch
---

A list on the unversioned REST path, such as `GET /rest/incident/listIncidents?limit=10`, returns the number of items that `limit` asks for, as it did in 0.x. It returned the whole list. A `limit` that is not a positive whole number is refused.
