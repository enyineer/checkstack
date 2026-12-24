---
"@checkstack/incident-common": minor
"@checkstack/catalog-common": major
---

New slot `IncidentActionsSlot` for buttons in the header of an incident page. "Page on-call" stands there now.

BREAKING CHANGES:

- `FROM_SYSTEM_PARAM` and `readFromSystemParam` are gone from `@checkstack/catalog-common`. The breadcrumbs lead back, so a page no longer needs to know which system opened it. Old links with the parameter still work.
