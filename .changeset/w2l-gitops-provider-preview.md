---
"@checkstack/gitops-backend-api": major
"@checkstack/gitops-backend": minor
---

The preview of a GitOps provider type gets what it manages with its title and last hash, so it can say what really changes.

BREAKING CHANGES:

- A provider type's `previewSync` receives `managedEntities` (`GitOpsManagedEntity[]`) instead of `managedEntityNames`.
