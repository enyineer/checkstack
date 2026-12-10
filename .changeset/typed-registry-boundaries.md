---
"@checkstack/backend": patch
"@checkstack/catalog-common": patch
---

Remove the remaining generic-erasing casts at registry boundaries: resource registration keeps a level-independent view of the resource, the settings registry stores the schema-independent part of a definition, and both plugin loaders store `init` / `afterPluginsReady` through one `eraseInit` helper instead of `as never`. The system-tab query client view documents why it is the boundary. No behaviour change.
