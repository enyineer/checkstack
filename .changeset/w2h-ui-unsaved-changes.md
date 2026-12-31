---
"@checkstack/ui": major
---

Dashboards moved to `useUnsavedChangesGuard`, so the older hook has no user left.

BREAKING CHANGES:

- `useUnsavedChanges` and its types `UseUnsavedChangesOptions` and `UseUnsavedChangesResult` are gone. Use `useUnsavedChangesGuard({ dirty })` with `EditorSaveBar`, which also asks before a navigation inside the app.

Charts on a wall screen that is zoomed or scaled fit their panel; before, the newest values were cut off on a TV.
