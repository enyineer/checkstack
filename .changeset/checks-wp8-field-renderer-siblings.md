---
"@checkstack/frontend-api": minor
"@checkstack/ui": minor
---

A contributed field renderer can change its siblings in the same update: `FieldRendererProps.onFormChange({ patch })` replaces several top-level fields of the form at once (so a renderer that keeps a derived field in step no longer drops an edit by calling `onChange` twice), and `FieldRendererProps.secretNames` lists the stored secrets the host knows. `StepPanelLayout` takes `dockMinWidth` for an editor nested in a page that already has columns. The step card header no longer grows past its card on a narrow screen (the Move and menu buttons were cut off).

A field renderer can also report problems the schema cannot express with `FieldRendererProps.reportIssues`: while any are reported the form is invalid (`onValidChange` is false and Save is blocked), in `DynamicForm` and `SchemaForm`. `FieldRendererProps.completionProvider` hands the host form's template completion (`environment.*` and so on) to a renderer's own template inputs, and `TemplateValueInput` takes an `inputRef` so a caller can read the caret.
