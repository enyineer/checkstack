---
"@checkstack/ui": major
---

Fix every Storybook accessibility violation in the components: `FormRow` gives its control an id and label automatically, scrollable `VirtualList` regions can be named and focused, the result viewer's text and tree views have accessible names and an empty value is no longer an empty tree, and the multi-type editor's format select is labelled.

BREAKING CHANGES:
- `PickableValue` no longer takes `tabIndex`. Pass `trigger: "inline"` for a value inside a row that manages focus itself (the result tree); the default `trigger: "button"` renders a focusable button as before.
