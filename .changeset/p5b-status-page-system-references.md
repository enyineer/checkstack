---
"@checkstack/status-page-common": minor
"@checkstack/status-page-backend": minor
---

Add `statusPage.listSystemReferences({ systemId })`: the status pages that show one system, with the public label of each component and whether the page is published (system hub "Affected downstream"). Each block is resolved by its owning widget's scope resolver, so groups are expanded by the domain widget and status-page-backend still imports no catalog package. Published pages report their published snapshot, unpublished pages their draft. Per-page read access is the `listKey: "pages"` post-filter. AI-exposed as a read tool.

State and scale:
1. Where does the state live? Status page layouts in the `status_pages` table (unchanged). The derived page -> component -> systems index is cached on the shared platform cache (`statuspage:system-refs:index`, 60 s TTL), never in process memory.
2. Same answer on every pod? Yes: every page create, update, publish, unpublish and delete deletes the shared key, which every pod sees with a distributed cache backend; the TTL bounds staleness from catalog-side changes (group membership, names).
3. Duplicated? No: the index is a cache of data derived from the layouts plus the widgets' own live scope resolvers.
