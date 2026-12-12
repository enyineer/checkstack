---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/catalog-backend": minor
---

Add the service-to-service auth procedures `listObjectsForTeams` (object ids a set of teams holds a viewer, editor or owner relation on) and `getObjectOwners` (owning teams per object), both read from the existing `relation_tuple` store. catalog-backend uses them to contribute the triage "My teams" scope (systems my teams own or edit) and the triage system directory (system names, links and owning team).

State and scale: both procedures query the shared relation-tuple table; nothing is cached pod-locally.
