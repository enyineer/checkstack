---
"@checkstack/status-page-frontend": minor
"@checkstack/status-page-common": minor
"@checkstack/ai-backend": patch
---

**New status page** now opens a full-page create editor at `/status-pages/new` (new route `statusPageRoutes.routes.create`, under Status pages in the breadcrumbs) instead of a dialog. The page groups the fields into Basics (title and URL slug, with a live preview of the full public address), Environments (optional, newly offered at creation) and Ownership (owning team), uses the shared editor save bar (blockers jump to their field, Ctrl/Cmd+S creates, leaving with unsaved input asks first) and lands in the existing builder once the draft is created. The create dialog on the status pages list is removed.

`@checkstack/ai-backend`: the docs index reflects the new "Creating a page" section of the status pages concept page.
