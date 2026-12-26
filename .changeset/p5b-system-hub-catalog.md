---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
---

Add the system hub: `catalog.getSystemSituation` (status and since, per-environment status, failing items, open incidents and maintenance, downstream reach, status page components, source coverage) and `catalog.getSystemActivity` (paged recent changes across sources). Domain plugins contribute through the new `systemHubExtensionPoint` in `@checkstack/catalog-backend`; status pages, automation runs and GitOps syncs are read with the caller's own permissions. Both reads are exposed to the AI assistant with an "investigating a system" guidance section. The new `catalog.system.situation_changed` signal (`SYSTEM_SITUATION_CHANGED`) tells the frontend to refetch.

`@checkstack/catalog-common` also defines the system page slot contract (`SystemTabsSlot`, `SystemTabSectionsSlot`, `SystemOverviewCardsSlot`, `SystemActionsSlot`, `SystemSettingsSectionsSlot`, `SystemRailSectionsSlot`, plus `orderSystemTabs` and `isSystemTabVisible`).

Deprecated (still rendered for one release): `SystemDetailsTopSlot`, `SystemDetailsSlot`, `SystemMetaSlot` (use `SystemSettingsSectionsSlot`) and `SystemEditorSlot`.

State and scale: every slice is read from the owning plugin's shared Postgres tables on each request (no materialized copy), so a read returns the same answer on every pod; change hooks are consumed with work-queue delivery so one pod broadcasts the signal per event.
