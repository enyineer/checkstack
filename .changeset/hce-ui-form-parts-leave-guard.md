---
"@checkstack/ui": minor
---

- `useUnsavedChanges` takes `blockNavigation`: while dirty, an in-app navigation to another page is held and the discard prompt shows (`confirmDiscard` continues it, `cancelDiscard` stays). `useUnsavedChangesGuard` turns it on, so its editors now ask before an in-app link leaves them, not only on tab close.
- `DynamicForm` takes `part: "essential" | "rest"` to render only the required fields without a default, or everything else (flat). `describeFormPart` reports a part's field count and whether a value in it differs from its default.
- `ResourcePicker` accepts an `aria-label` for its search field.
