---
"@checkstack/ui": major
---

One look and one wording for actions, columns, search, settings forms and figures. New: `ActionIcon`, `SettingsSaveBar`, `kind` on row actions, `searchValue` and `identifier` on the name of a list, `count` on `DataTableFilterBar`, `note` and `variant="plain"` on `StatTile`. `DataTable` writes the search box, the filters, the count and the empty text from its `noun`. Every focusable element shows the same ring, and a switch that cannot be moved no longer looks like one that is off. A `SegmentedControl` that does not fit turns into a dropdown on touch screens too, also beside other controls in a row. `SettingsForm` no longer counts as edited when another section saves the same settings.

BREAKING CHANGES:

- `DataTable` takes `columns` as `ListColumns` only. The array of `DataTableColumn` with `renderMobileCard` is gone, and so is the type `DataTableColumn`. Saved sorts and filter links are kept by column id, so keep your ids.
- `DataTable` has no `searchPlaceholder`, and a filter has no `anyLabel` or `filterAnyLabel`. The words come from `noun` and `label`; `DataTableFilterBar` needs `noun` too.
- The name and status columns have no `header`. A row that shows the name of something else says so with `nameOf`.
- `RowAction`, the actions of a list and the "..." menu take `kind` ("edit", "delete", ...), or `label` with `icon`. `RowAction` needs `name`, and its `label` is the bare verb. A menu item takes `disabledReason` instead of `disabled`.
- `SearchInput` takes `what="systems"` instead of `ariaLabel` and `placeholder`; a tab of `StepTypePicker` takes `searchFor` instead of `searchPlaceholder`.
- `SettingsForm` has no `saveLabel` and `SchemaForm` no `submitLabel`: the button says "Save changes". `EditorPage` takes `nextStepLabel`, only for a save that leads on to another step.
- `Alert` colors an icon only inside `AlertIcon`.
