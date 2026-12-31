---
"@checkstack/ui": major
---

A failed script test always says "Failed", and wide content stays inside its box on a phone.

- `ScriptTestPanel` shows "Failed" for an exit code other than 0, also when the result has no `error`. Before, it said "Passed".
- `ActionCard` moves its controls under the title on a narrow screen. Before, they covered the title and ran out of the card.
- `MenuList` goes around the `DropdownMenuItem`s of a popover: screen readers announce a named menu, and the arrow keys, Home and End move in it.
- `LoadingSpinner` and a `QueryBoundary` without `kind` tell screen readers "Loading".
- Options of `Select`, `SuggestInput` and `ResourcePicker`, the rows of `VariablePicker`, the calendar of `DateTimePicker` and the names in a list are large enough for a finger. A day in the calendar is announced with the number it shows.
- A control you tab or jump to in an editor no longer lands under the save bar. A pinned bar of your own does the same with `useShellBottomBar`.
- `Stepper`, `SchemaViewer`, `DistributionBar` and `KpiValue` break long words and numbers instead of growing wider than the page.

BREAKING CHANGES:

- `ScriptTestPanel` has no `toEnvelope`, `outcomeNote` and `onPick` any more. Nothing used them. Show a result of your own with `ResultViewer`.
