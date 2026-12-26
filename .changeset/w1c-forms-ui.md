---
"@checkstack/ui": major
---

One row for every field, one way to report a problem, and opening a record changes nothing.

- `FormRow` draws the label line, one sentence of help, the control and the error. `optional` puts a muted "Optional" after the label, `more` holds longer help behind the "i".
- `DynamicForm` shows each problem at its field after a save attempt (`revealAllErrors`, set by `EditorSaveBar` on editor pages) or when the person changed and left the field. `onProblemsChange` reports every problem with the DOM id to jump to.
- Defaults and constants of a schema go through `onDefaultsFilled`, never through `onChange`. `useEditorForm` has `fillDefaults` for it.
- `EditorSaveBar` has a `publish` slot. A `SchemaForm` with a sticky save bar keeps the focused control above the bar, too, and several pinned bars on one page no longer undo each other.
- `useEditorSections` fails in development when a section has no title, instead of naming it "this section".
- `SecretEnvEditor` and `DurationInput` fit a 320 px phone.
- An option card shows its badge beside the title, so the description keeps the whole width. A fixed connector type wraps its badge and button on a phone.
- The text editor of a structured field says a problem once, with its place.
- `Input` and `PasswordField` have `leadingIcon`, `SelectItem` has `description`, `SchemaForm` has `requireChanges`, and `useFormErrors` replaces the browser's own messages in hand-written forms.
- Long options in a `Select` wrap and stay on the screen. Radio buttons look like checkboxes. An empty list says so in one line.

BREAKING CHANGES:

- `DynamicForm`, `PluginConfigForm`, `SchemaFormSections` and the `form` of `ConnectorSetupLayout` require `onDefaultsFilled`. Apply the function it passes to the draft and to the saved copy.
- `showInlineErrors` is removed. Use `revealAllErrors`.
- `FormRow` has no `help`. Use `hint` for one sentence and `more` for the rest.
- `LabelWithHelp`, `resolveSchemaAnchor`, `schemaAnchorChain`, `shouldRevealIssues`, `nextRadioIndex`, `tabStopIndex`, `formatSecondsShort` and `formatTestDuration` are removed. Use `FormRow` with `more`, the `fieldId` of a problem, `formatDuration` from `@checkstack/common` and `testDurationNote`.
- `DynamicForm` renders nothing for a schema without fields. Say so on the page if it matters.
- The switch text of `ConnectorSetupLayout` is your `status.label`; there is no default.
- The save button of `EditorSaveBar` in edit mode says "Save changes" unless you pass `saveLabel`. Update tests that look for it by name.
