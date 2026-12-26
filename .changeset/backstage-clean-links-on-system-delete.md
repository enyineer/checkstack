---
"@checkstack/backstage-backend": minor
---

Deleting a catalog system now removes its Backstage component links (`backstage_entity_links`, annotation, imported and ignored rows) via the `catalog-system` entity tombstone, delivered once per cluster. A guarded forward-only migration removes the dangling rows that accumulated before (a no-op where the catalog schema does not exist). `@checkstack/backstage-backend` now depends on `@checkstack/automation-backend` and `@checkstack/catalog-backend-api`.
