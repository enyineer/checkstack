---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
---

Deleting several systems, groups or environments is one request and one message, for example "2 systems deleted. Kept: 1 managed in Git." New procedures: `bulkDeleteSystems`, `bulkDeleteGroups` and `bulkDeleteEnvironments`. Each takes `ids` and answers with a result per id. Adding many systems to a group or an environment also reports once.
