---
"@checkstack/ui": minor
"@checkstack/queue-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/automation-frontend": patch
---

A page shows at most two navigation columns and one tab row.

- `@checkstack/ui`: `EditorBody` hides the section index when an editor has fewer than three sections (`shouldShowSectionIndex`, `MIN_SECTIONS_FOR_INDEX`); editors with three or more sections look exactly as before. `SettingsPageLayout` no longer renders the page's section tabs on a sub-route of the page (the role editor under Teams and access). `EditorSectionIndex` carries `data-nav-column`.
- Queue, Cache and Developer tools replace the second tab row inside their page tabs with a segmented control (job state, entry sort, API view, snippet language).
- Every `<aside>` and `<nav>` now says what it is with `data-nav-column` or `data-nav-ok`, enforced by `scripts/nav-columns-tagged.test.ts`.
