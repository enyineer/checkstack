---
"@checkstack/navigation-backend": patch
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
"@checkstack/catalog-frontend": patch
---

A default environment that is deleted is cleared for everyone who chose it. Pages ignore an environment that no longer exists or that you may not see, so Home does not report that all is well while it hides the problems of the other environments.

`useReportEnvironmentDirectory` takes `undefined` while the list is not loaded.
