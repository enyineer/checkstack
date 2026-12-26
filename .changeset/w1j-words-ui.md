---
"@checkstack/ui": major
---

Every question a page asks comes from a helper, so its words cannot differ from page to page.

- `confirmAction` knows more actions: `approve`, `link`, `invite`, `lower`, `stopTrusting`, `markVerified`, `pause`, `leaveUnfinished`, `closeUncopied`, `upgrade`, `downgrade`, `reinstall` and `sendDestructive`.
- `actionWording` is exported for a dialog that has its own body.

BREAKING CHANGES:

- `useConfirm()` returns only `confirmDelete`, `confirmAction` and `confirmDiscard`. The free-form call `confirm({ title, description, ... })` and the types `ConfirmFn` and `ConfirmOptions` are gone. The type is now `ConfirmHelpers`.
- `useUnsavedChangesGuard` has no `prompt`. Pass `unfinished: { name, effect }` when everything is saved but a last step is open; otherwise pass nothing.
- `useUnsavedChanges` has no `message`, and `DEFAULT_DISCARD_MESSAGE` is gone.
- `shownOnceCloseQuestion` is gone; `ShownOnceDialog` asks by itself.
- `ConfirmationModal` has no `confirmPhraseLabel` and no `confirmPhrasePlaceholder`: the instruction reads the same everywhere.
- `groupNeighbours` is now `groupNeighbors`.
