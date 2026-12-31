---
"@checkstack/status-page-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-frontend": patch
---

Status page builder.

- New `statuspage.previewStatusPage` (read, by id) resolves the saved draft with the published page's resolvers; the builder preview shows that real data and asks for a save on edited blocks.
- A pristine page no longer shows "unsaved changes" (the draft is seeded with widget defaults).
- Link colour is a colour picker with hex text, stored as the HSL triple.
- Custom domain and email subscribers are marked "Applies immediately".
