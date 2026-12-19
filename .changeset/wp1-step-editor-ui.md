---
"@checkstack/ui": minor
---

Add the shared step editor platform: `useStepList` / `StepList` (sortable list with stable keys, pointer and keyboard drag, Move up / Move down, duplicate, delete and screen reader announcements), `StepTypePicker` (searchable, tabbed listbox), `StepPanelProvider` / `StepPanelLayout` / `StepPanelPortal` (docked panel or bottom sheet), `StepTestDrawer`, `StepBadge` and `StepVariablesPanel`. The `${{ }}` template completion (`createTemplateCompletionProvider`, `createFieldCompletionProvider`) moves here with a pluggable field source and `stepVariableCompletionFields` for `${{ steps.<id>.<name> }}`. `ActionCard` gains `reorder`, `trailing` and `selected`. `DynamicForm` shows a validating JSON/YAML text editor for a plugin field kind with no renderer and passes the nested validation issues to contributed renderers.
