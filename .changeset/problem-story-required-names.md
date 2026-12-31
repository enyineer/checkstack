---
"@checkstack/automation-backend-api": major
"@checkstack/backend-api": major
"@checkstack/common": major
"@checkstack/frontend-api": major
"@checkstack/healthcheck-backend-api": major
"@checkstack/problems-backend-api": major
"@checkstack/problems-common": major
"@checkstack/test-utils-backend": major
"@checkstack/test-utils-frontend": major
---

Names are now required where a plugin declares something people read, and a problem's story is required.

BREAKING CHANGES:

- `PluginMetadata.title` is required. Add a `title` to your plugin metadata. Tests build metadata with `testPluginMetadata({ pluginId })`; the host uses `corePluginMetadata`; service-registry code that only needs the id takes `PluginIdentity`.
- `defineAccessRule` requires a resource `label` (`AccessRule.resourceLabel`): add the noun people read, for example "Health check".
- Automation actions, triggers, entity triggers and numeric-state triggers require a `category` (the picker group heading): add the group your item belongs to. The "Uncategorized" fallback is gone.
- `CollectorStrategy.instanceNoun` (`{ singular, plural }`) is required, so health-check problems say "4 of 5 requests": add `{ singular, plural }` to your collector.
- `report()` of a problem kind requires a `story` when `condition` is `"bad"`. Add a `story` to every bad report. A `"clear"` report may omit it: the platform keeps the latest story and freezes it at close.
- Health-check strategies and collectors may contribute story links with the optional `storyLinks` hook; stream strategies add "Open stream" as the primary link and the story links the catalog system.
- Problem story link resolvers hide a link only when the target is forbidden or gone (`hideUnavailableTarget`, `isAccessDeniedError`); other failures surface.
- `ProblemSummary.headline`: problem lists show what is wrong under the title.
- Team grant editors group resource kinds under their owning plugin.
- The `no-raw-id-display` lint rule also covers `*.logic.ts` for plugin-defined ids.
