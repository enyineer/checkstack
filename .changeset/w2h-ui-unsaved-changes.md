---
"@checkstack/ui": major
---

Dashboards moved to `useUnsavedChangesGuard`, so the older hook has no user left.

BREAKING CHANGES: `useUnsavedChanges` and its types `UseUnsavedChangesOptions` and `UseUnsavedChangesResult` are gone. Use `useUnsavedChangesGuard({ dirty })` with `EditorSaveBar`, which also asks before a navigation inside the app.
