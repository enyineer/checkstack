---
"@checkstack/backend": minor
"@checkstack/navigation-common": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/queue-common": minor
---

New `pluginmanager.listExtensionPoints` lists every extension point with what each plugin registered (also an AI read tool). Settings procedures from `defineSettings` are merged into a plugin router by the host. The navigation findability settings and the queue lag thresholds are `defineSettings` definitions; their procedure names and persisted ids are unchanged.
