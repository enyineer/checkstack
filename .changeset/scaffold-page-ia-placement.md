---
"@checkstack/scripts": patch
"@checkstack/frontend-api": patch
---

The plugin scaffold places its sample page under Explore instead of a hand-written route under Settings > Platform, where no settings surface showed it. The IA audit (`check:ia` and `doctor`) now rejects a listed route under a settings node that is not synthesized from a `defineSettingsPage` descriptor.
