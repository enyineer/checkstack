---
"@checkstack/status-page-frontend": major
---

The public status page and its builder are redrawn.

- Every public state (loading, not available, not found, nothing on the page yet, an incident, a maintenance) has the same frame with the owner's logo, name and color, works from 320 px on and follows light and dark. The brand color is made readable on the background it is shown on.
- The answer to a link from a subscription mail is at the top of the page, says whether it worked, and offers to try again. The email form shows its errors at the fields.
- Every status has its own word and sign. A block that cannot be shown says so instead of leaving a gap.
- The builder is an editor page with sections and one save bar that holds **Publish**. It shows whether visitors see the current blocks, asks before a page is taken offline, and warns before unsaved changes are lost. The title and the address are required fields with their errors at the field.

BREAKING CHANGES:
- `DetailShell`, `LoadingShell`, `ErrorShell` and `NotFoundShell` of `@checkstack/status-page-frontend/public-kit` take the `slug` of the status page and its address (`backHref`).
- `PublicLoading` and `PublicReadError` are removed. Use `PublicSkeleton` and `PublicUnavailable`.
