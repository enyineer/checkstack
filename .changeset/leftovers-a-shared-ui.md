---
"@checkstack/ui": major
---

Smaller fixes in the shared components.

- `PageLayout` keeps the "..." menu beside the buttons on a phone, also at 320 px.
- `EditorSaveBar` shows Cancel, Discard and Save in one row on a phone.
- `NoResultsState` and the filter bar of `DataTable` name what they clear: "Clear search", "Clear filters" or "Clear search and filters".
- A `DataTable` inside a section with padding lines up with that section.
- The hover line of `MultiSeriesChart` follows the pointer in a zoomed layout.
- A closed form section says what is missing: "Not filled in yet: ...".
- `SettingsSection keepTitle` shows the title also when the section is alone on its page.
- `QueryErrorState` takes a `hint`, and `SectionCardError` is the failed read of a `SectionCard`. Options that could not be loaded offer "Try again".

BREAKING CHANGES:

- `CopyableValue` no longer takes `shownOnce` and `warningMessage`. Show a value that appears once with `ShownOnceDialog`.
- `NoResultsState` needs `active` together with `onClear`: `active={{ search, filters }}`.
- `DataTable surface={false}` adds no distance of its own any more. Inside a card without padding pass `surface="flush"`.
- `SectionCardMessage` no longer takes `kind`. Use `SectionCardError` with `error`, `resource` and `onRetry` for a failed read.
- `onOptionsLoaded` of the dynamic options field reports `failure: { error, retry }` instead of `error: string`.
