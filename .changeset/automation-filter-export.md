---
"@checkstack/automation-backend": patch
---

Export `automationFilterExtensionPoint` (and its `AutomationFilterExtensionPoint` interface) from the package root, so other plugins can contribute template filters. It was registered but not importable.
