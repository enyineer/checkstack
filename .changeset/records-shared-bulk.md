---
"@checkstack/common": minor
"@checkstack/ui": major
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": patch
"@checkstack/catalog-frontend": patch
---

Add helpers for bulk actions over more ids than one call takes (`chunk`, `runBulkAction`, `BULK_ID_LIMIT`), and let the label of a system link be cleared.

BREAKING CHANGES:
- `LinksEditor` calls `onEdit` with `label: string | null`. Pass `null` on to remove the label.
