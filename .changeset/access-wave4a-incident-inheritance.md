---
"@checkstack/incident-backend": minor
"@checkstack/incident-common": patch
---

Incidents follow the team's role on their systems (operational inheritance): a team Responder on a system can create, acknowledge, post updates to and resolve its incidents without a grant on each incident, an Editor can also change and delete them, and a Viewer reads. Creating an incident no longer needs an owning team. An incident attached only to private systems is hidden from callers with no team role on them, in the platform decision; the per-router `visibleBySystem` filter is removed. Link changes are announced through the inheritance registry.
