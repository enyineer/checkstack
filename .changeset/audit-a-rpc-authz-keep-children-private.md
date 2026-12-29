---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/catalog-backend": patch
"@checkstack/catalog-common": patch
---

Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first.
