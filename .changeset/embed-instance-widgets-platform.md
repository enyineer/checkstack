---
"@checkstack/embed-common": minor
"@checkstack/embed-backend": minor
"@checkstack/backstage-backend": minor
---

Add instance-scope embed widgets. A widget declaration and descriptor gain an optional `scope` (`viewer` or `instance`), `resolveWidgetData` takes an optional `filter` (`groupId`, `mineOnly`), and the pure `decideInstanceWidgetAccess` decides instance widgets (a caller who may read no system is denied, a filter that matches nothing is an honest empty result, capped at `INSTANCE_SYSTEM_CAP`). `defineEmbedWidget` accepts `scope` and `isTruncated`, which the platform lifts into the envelope's `truncated` flag, and `chunkIds` helps widgets read in bulk-sized chunks. The Backstage entity-link provider resolves instance scope from the caller's own catalog access and applies the filter.
