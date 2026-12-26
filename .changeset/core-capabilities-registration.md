---
"@checkstack/backend": patch
---

Register the plugin manager and API docs capabilities. These two have no backend plugin of their own, so their capabilities are now registered by the core backend (`registerCoreCapabilities`) next to their access rules, and they appear in roles, presets and the capability registry.
