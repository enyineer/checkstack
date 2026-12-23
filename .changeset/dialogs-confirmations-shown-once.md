---
"@checkstack/ui": major
---

One way to ask, one way to show a secret, and calmer dialogs.

- `useConfirm()` gains `confirmDelete({ type, name, loses })`, `confirmAction({ action, name, effect })` and `confirmDiscard()`. You pass facts; the title "Delete Payments?", the sentence and the button "Delete team" come from the kit. With `run` the work happens inside the dialog: spinner and "Deleting...", and an error in place.
- Discarding edits: "Keep editing" is the filled button with the focus, leaving is outlined in red, in every editor.
- `ShownOnceDialog` shows a token, secret or link that cannot be shown again, and asks before it is closed without a copy.
- `CancelButton` is the one outlined Cancel outside a dialog.
- A confirmation without a message no longer leaves a gap, an info confirmation shows an info sign instead of a check mark, and the X is off while the action runs.
- The hole above dialog buttons is gone. The buttons of a dialog over a dialog stand out, because the lower one is dimmed.
- A `Sheet` never starts with the focus on a button such as "Delete".
- A long address in a toast wraps, and its close button is a normal icon button.
- `CopyableValue` and `CodeBlock` are the same box with the copy button inside; long lines wrap on a phone.
- `DangerZone` takes delete facts in `confirm` and waits for a promise from `onConfirm`.

BREAKING CHANGES:

- `PopoverContent` is padded (`p-3`). Pass `flush` when the content brings its own rows; a `p-*` class still wins.
- `confirmButtonVariant` takes `{ variant, mainAction }`, and `confirmationVariantStyles` has no `confirmClassName`.
- `DialogCancel` accepts only the `secondary` and `primary` variants.
- The default discard prompt reads "Your changes are not saved." with the button "Discard changes".
