---
"@checkstack/catalog-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/ai-backend": patch
---

Catalog systems and environments get full-page editors instead of dialogs.

- **New system** (`/systems/new`) is one page with Basics (name, description, the "one system, many environments" hint), Custom fields (with an inline preview of the `{{ system.metadata.<key> }}` expression each field is read as) and Ownership, and one **Add system** in a sticky save bar that lists what blocks the save and jumps to it. **Clone** opens the same page seeded from the source (`?cloneFrom=<id>`). Saving returns to the Systems configure mode, which offers "Add a health check" for the new system (`?created=<id>`).
- A system is edited on its hub's **Settings** tab: the About section is now an inline form (name, description, custom fields) with one **Save changes** bar that appears once something changed and guards leaving with unsaved changes. A row's **Edit** in configure mode opens that tab.
- Environments get `/systems/environments/new` (and `?cloneFrom=<id>`) and `/systems/environments/:environmentId`: Basics, Custom fields (with an `{{ environment.<key> }}` preview), Ownership when creating, Team access when editing, a GitOps lock banner and read-only page for managed environments, and a save summary naming how many attached systems read the fields. Saving returns to the Environments list.
- The create, clone and edit routes sit under Systems and Environments in the breadcrumbs. `?configure=1&action=create` and the retired `/systems/config?action=create` now open the New system page.
- `@checkstack/catalog-common`: new routes `createSystem`, `createEnvironment`, `editEnvironment`, and hrefs `catalogCreateSystemHref`, `catalogEditSystemHref`, `catalogCreateEnvironmentHref`, `catalogEditEnvironmentHref`, plus `CATALOG_CLONE_FROM_PARAM` and `CATALOG_CREATED_PARAM`. `catalogConfigureHref({ create: true })` now returns `/systems/new` and accepts `created`.
- The AI docs index reflects the updated systems, environments and getting-started docs.

Internal changes: `catalog-frontend` no longer has the internal `SystemEditor` and `EnvironmentEditor` dialogs, and `CustomFieldsEditor` takes `id` and `scope` (its own label and description moved to the editor section). `?configure=1&action=create` no longer opens a dialog; it redirects to `/systems/new`.
