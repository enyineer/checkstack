---
"@checkstack/healthcheck-frontend": minor
---

Add the visual rule editor (`RuleEditor`) for a health check item's rules, replacing the assertion builder.

- The top level reads "All of these must hold"; rules and groups (All of / Any of / None of, one nesting level, with an optional name) are fully editable: add a rule or group, change a group's mode, move a rule into or out of a group, reorder with buttons or Alt+Up / Alt+Down, duplicate, and delete with an inline Undo. Focus follows every structural edit.
- Rule rows read as sentences with worded operators filtered by the field kind, a value input by kind with its unit, and a JSONPath input for JSON and list fields with autocomplete from the paths seen in the last test. The match mode (every / any / none / item at index) only shows for a path that can match several values or a list field, and defaults to "every value".
- Severity shows as a chip only when Degraded and is changed under the row's "More", next to Optional and "Compare as". Group members inherit the group's severity.
- Inline validation uses the shared `validateAssertionSet` (the server's rules): nothing is red while typing on a fresh form, a format error shows when you leave the field, and every issue shows once the first Save or Test was attempted. Repeated rules get a muted "adds nothing" hint.
- With a test sample, every rule and group shows its live verdict from the shared evaluator (Passes / Fails / Skipped / Rule error, with the value seen), greyed and marked stale when the sample no longer matches the config.
- The empty state explains that a run is healthy as long as the check completes and offers the collector's recommended rules.
- `ruleFromPick` now gives a picked rule an id unique within its target check item and an operator and "compare as" type that suit the value and the field kind; `describePickedRule` returns the matching sentence for the pick popover. Fixes picks on a check item whose id prefixes another's being numbered against the wrong item.
