---
"@checkstack/gitops-backend": patch
"@checkstack/gitops-common": patch
"@checkstack/gitops-frontend": patch
---

Say on the provider when an object could not be synced. Show a manifest section that no installed plugin provides as not applied, and apply it once the plugin is installed. Keep the record of an object that could not be deleted because its plugin is not installed. Only orphaned entries can be dismissed. Editors stay locked for every managed object, whatever its last sync did.
