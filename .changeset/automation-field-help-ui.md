---
"@checkstack/ui": minor
"@checkstack/backend-api": minor
---

Add `FieldHelp` and `LabelWithHelp`: a small "i" toggletip next to a field label that opens a short popover with a summary, details, an example and a docs link (keyboard accessible, no animation in low-power mode). `DynamicForm` renders it for any field that declares the new `x-help` schema extension, and `configString({ "x-help": { ... } })` carries it through `toJsonSchema`. Fix the expression field hint so `{{ }}` never wraps apart, and add a one-click "Remove them for me" fix when `{{ }}` is typed into an expression.
