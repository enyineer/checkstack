---
"@checkstack/ui": major
---

Remove the IDE layout, which no editor uses any more (the health check editor is now one page).

BREAKING CHANGES:
- `IDELayout`, `IDETreeNode`, `IDETreeSection`, `IDEStatusBar`, `IDEValidationDot` and the `ValidationIssue` type are removed from `@checkstack/ui`. Lay an editor out as one page of sections (see the health check editor) and list Save blockers next to its Save button.
