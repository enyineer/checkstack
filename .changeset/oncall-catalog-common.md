---
"@checkstack/catalog-common": minor
---

Add `CatalogGroupRowSlot`: a per-row cell of the groups table. Every row receives the same memoized `visibleGroupIds`, so a filler reads for the whole table in one query.
