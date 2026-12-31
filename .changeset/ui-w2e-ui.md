---
"@checkstack/ui": major
"@checkstack/common": minor
---

`ActionCard` keeps the name on its own line on a phone; the badge sits below it. New: `EditorSectionJump`, one "Go to section" button for the sections of a long editor on a phone, `warningAnchor` on `EditorSaveBar`, which turns the warning into a link to where it is solved, and `findFieldElement`. In a result, check items that failed for the same reason share one line ("All 5 requests failed: connection refused"), and only a rule that failed is marked as the one that decided. The step panel keeps its header in place on a phone.

A result envelope can say that a rule comes from a check item's own settings (`derived`), how many check items ran (`itemCount`) and what several of them are called (`itemErrors[].itemNoun`).

BREAKING CHANGES:

- `ItemErrorsPanel` takes the `result` instead of `itemErrors`.
- `describeStepBadge` and `StepBadgeDescription` are no longer exported. Use `StepBadge`.
