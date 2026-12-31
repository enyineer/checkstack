---
"@checkstack/ai-backend": minor
"@checkstack/status-page-backend": minor
"@checkstack/catalog-backend": minor
---

Deleting a catalog system now cleans up the two platform plugins that kept its id.

- ai-backend: the system-scoped memories of a deleted system are deleted. `aiSystemScopeExtensionPoint` gains `provideSystemDeletions(subscribe)` (the catalog contributes the deletions, ai-backend never imports it) and the memory store gains `deleteForSystem`. A migration deletes the memories of systems that no longer exist.
- status-page-backend: the id leaves every email subscriber's system filter. New `statusPageSystemDeletionExtensionPoint` and `SubscriberService.removeSystemReferences`. An empty filter means "all systems", so a subscriber whose filter named only the deleted system is deleted instead of silently widened to every system. A migration cleans the ids that dangled before.
- catalog-backend: contributes both deletions through the tombstone listener.

Behaviour change: `AiSystemScopeExtensionPoint` has a new required method `provideSystemDeletions`; a plugin that implements the extension point itself (only tests do) must add it.
