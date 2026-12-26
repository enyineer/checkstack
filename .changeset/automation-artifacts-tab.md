---
"@checkstack/automation-frontend": minor
"@checkstack/automation-common": minor
"@checkstack/catalog-frontend": minor
"@checkstack/common": minor
---

Show automation artifacts in the UI.

- An automation now has an **Artifacts** tab (`/automations/:automationId/artifacts`): the records its steps produced with their type, key (a system key shows the system's name and links to it), Open/Closed state with the closed time, created time and the producing run. Filter by state (open by default) and type, load older ones with "Load more", and expand a row to read the artifact's data. It needs the same access as the automation.
- A system's Automations tab gains an **Automation records** section listing the open artifacts about that system, grouped by automation. It is hidden when there are none or you cannot read automations.
- `@checkstack/automation-common` adds `AutomationEntityLinkSlot`, through which the plugin owning an entity kind resolves ids (such as artifact keys) to named links, and the `artifacts` route. Catalog contributes the `catalog.system` resolver.
- `@checkstack/automation-frontend` exports `ArtifactDataView`, `artifactTypeLabel` and `artifactFiltersToParams` for other plugins' artifact surfaces.
- `@checkstack/common` adds `APP_DOC_SLUGS.automations`.
