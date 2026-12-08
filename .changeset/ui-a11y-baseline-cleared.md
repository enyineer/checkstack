---
"@checkstack/ui": minor
---

Accessibility: clear the Storybook axe baseline (54 entries to 0).

- `Toggle` accepts `id`, so a `<Label htmlFor>` names it; `DynamicForm` boolean fields pass it.
- `DurationInput` gets `unitAriaLabel` (default "Duration unit"); the `Pagination` page-size select is named "Rows per page"; the `DateTimePicker` calendar button, `StrategyConfigCard` expander, `KeyValueEditor` / `SecretEnvEditor` remove buttons and the secret visibility toggle now have accessible names (the toggle also a 24px target).
- `Slider` forwards `aria-label` / `aria-labelledby` to its thumb.
- `Tabs` only sets `aria-controls` when the active tab's `TabPanel` is mounted.
- `TraceWaterfall` rows are no longer a button wrapping a button: the span name is the keyboard-focusable select control and the expand chevron is a 24px target.
- `ColorPicker` no longer nests the native color input in its swatch button; `Markdown` renders images with an empty `alt` when none is given; `CopyableValue` multiline blocks are keyboard-scrollable; `DropdownMenuSeparator` has `role="separator"`; the `fx` toggles carry "fx" in their accessible name.
- `CodeEditor` switches to accessible `checkstack-light` / `checkstack-dark` Monaco themes (replacing the pure-red `attribute.name` token) once the editor services are ready.

BREAKING CHANGES: none for consumers. A `Select` trigger without a visible label still needs its own `aria-label`, because combobox roles are not named from their content.
