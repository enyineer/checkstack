---
"@checkstack/frontend-api": major
---

`auditIaPlacement` no longer takes a `configPathAllowlist`: every new `/config` page is rejected.

BREAKING CHANGES:
- The `configPathAllowlist` option of `auditIaPlacement` is removed. Fold a management page into its landing page instead of allowlisting it.
