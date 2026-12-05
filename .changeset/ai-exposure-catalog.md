---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
---

Catalog procedures now declare AI exposure: system detail, groups, contacts, links, environments and views are available to AI agents as tools (system, group and environment creation and membership keep their hand-authored tools). `getSystems`, `getGroups` and `listEnvironments` gained optional `query` (case-insensitive name substring, matched in SQL) and `limit` inputs so agents can resolve a name to an id; callers that send no input behave exactly as before.
