---
"@checkstack/auth-frontend": major
"@checkstack/ai-frontend": major
"@checkstack/automation-frontend": minor
"@checkstack/automation-common": minor
"@checkstack/status-page-frontend": minor
"@checkstack/status-page-common": minor
"@checkstack/catalog-frontend": minor
---

Platform frontends no longer depend on `@checkstack/catalog-common`. Following the dependency-direction rule, the catalog now plugs into the platform instead of the platform reaching into the catalog. Behaviour is unchanged for a normal install.

- `status-page-common` adds `StatusPageScopeSourceSlot` (plus the `StatusPageScopeOptions` types). The status-page builder reads its system, group and environment pickers from it, and `catalog-frontend` contributes the loader.
- `automation-common` adds `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER`. The automation editor's `state` condition picker reads its entities from the resolver contributed under that name through `AutomationOptionsResolverSlot`, and `catalog-frontend` contributes it.
- `ai-frontend` exports `loadSystemMemoryButton` (and `SystemMemoryButtonProps`). The "Assistant Memories" button now takes `systemId` / `systemName` instead of a catalog `System`, and `catalog-frontend` mounts it in its own `SystemMetaSlot`.
- `catalog-frontend` now fills its own `CatalogSystemActionsSlot`, `CatalogSystemBulkActionsSlot` and `SystemMetaSlot` with auth's `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ResourceManagedBy`.

BREAKING CHANGES:
- `@checkstack/auth-frontend` and `@checkstack/ai-frontend` no longer contribute to the catalog's system slots: the slot extension ids changed from `auth.catalog.*` / `ai.system-meta.memories` to `catalog.*`. Look the extensions up by the new ids; installs that load `catalog-frontend` need no change.
- `@checkstack/ai-frontend`: the "Assistant Memories" button takes `systemId` / `systemName` instead of a catalog `System`. Pass the two fields.

The status-page builder and the automation `state` condition picker show no catalog data unless a plugin contributes it through the new slot / resolver name (`catalog-frontend` does).
