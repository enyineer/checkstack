---
"@checkstack/catalog-common": major
"@checkstack/catalog-backend": major
"@checkstack/catalog-frontend": major
---

Remove the unused saved catalog views feature and the unused `getSystemGroupIds` procedure. A forward-only migration drops the `views` table; the orphaned `catalog.view.read` / `catalog.view.manage` access rules are cleaned up at boot.

BREAKING CHANGES:
- `catalog.listViews` and `catalog.createView` are removed from `catalogContract` (and the SDK). There is no replacement; no UI used saved views.
- `catalog.getSystemGroupIds` is removed from `catalogContract`. Use `catalog.getSystemGroups`.
- `ViewSchema`, `View`, `CreateViewInputSchema` and `catalogViewRules` are removed from `@checkstack/catalog-common`, and `catalogAccess.view` is gone. The `saveViews` capability is removed and `viewSystems` no longer includes a view rule.
- `View` is no longer re-exported from `@checkstack/catalog-frontend`.
