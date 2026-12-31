---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": patch
"@checkstack/catalog-frontend": patch
---

Adding or removing an environment on the catalog page no longer undoes a change somebody else made. The new `changeSystemEnvironments` procedure adds and removes single environments.

Editing a system or environment keeps the type of every custom field you did not change. All systems and groups are registered for notifications even with more than 1000 of them, and a failure there is logged as a warning.
