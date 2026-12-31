---
"@checkstack/ui": minor
---

ResultViewer pick mode: clicking a pickable value now opens a small popover anchored to it with the suggested rule sentence and "Add rule"; Shift+click adds the rule directly. In the JSON tree (an ARIA tree with roving focus), Enter on a value opens the popover and Shift+Enter adds directly; focus returns to the tree row when the popover closes.

- New optional `describePick?: (pick: ResultPick) => string` on `ResultViewer` and `ResultValue` supplies the sentence; without it the popover shows `defaultPickSentence(pick)` ("<label> <operator> <value>").
- New exports: `PickableValue` (the value button with its popover, for custom viewers) and `defaultPickSentence`.
- `resolveTreeKey` takes `shiftKey` and returns `activateDirect` for Shift+Enter.
