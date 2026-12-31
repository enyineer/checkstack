---
"@checkstack/ui": major
---

Add the shared components the UI-kit consistency sweep needs, and extend existing ones so frontends stop hand-rolling them.

New components: `RadioGroup` / `RadioGroupItem`, `OptionCardGroup` / `OptionCard` (single and toggle modes), `SearchInput`, `IconButton` (the one icon-only button API: sizes md, sm, xs), `CopyButton` and the `useCopyToClipboard` hook, `Kbd`, `CodeBlock` / `InlineCode`, `ProgressBar`, `Subheading`, `Panel`, `EmptyHint`, `DangerZone`, `Chip` (removable, toggle, dashed add) and `ListboxOption`.

Extended: `FactList` (size, layout, columns, divided, mono, labelWidth, node labels), `Badge` (size, mono, truncate, as), `Button` (`size="inline"` for link-in-a-sentence), `DropdownMenuItem` (disabled, disabledReason, tone, dense, selected), `QueryErrorState` (compact), `Spinner` (icon, label), `SegmentedControl` (multiple, allowDeselect, wrap, count, icon), `Disclosure` (variant row, trailing), `Table` (density compact, bare), `BackLink` (asChild), `CopyableValue` (truncate, maxHeight, inline), `KpiValue` (size lg).

Dates: `DateTimeText` gains modes `datetime-seconds`, `date` and `time`, a `liveMs` option, and always renders in the user's display time zone; the new `useDateFormatters()` hook returns the same formatters for strings (aria-labels, toasts). `formatDateTimeSeconds` is exported.

BREAKING CHANGES:

- `SegmentedControl` props are now a discriminated union (`multiple`, `allowDeselect`, or plain single). Pass the props of the mode you use; the plain single mode is unchanged.
- `Fact.label` is a `ReactNode`. Give a fact with a node label a `key`.
- `Badge` takes explicit props instead of extending `HTMLAttributes<HTMLDivElement>`. Pass `title`, `size`, `mono`, `truncate` or `as` instead of arbitrary div attributes.
- `DropdownMenuItem` with `selected` renders `role="menuitemradio"` instead of `menuitem`.
- `BackLink` renders `type="button"`; wrap a router link with `asChild` instead of nesting a `Link` in a button.
- `CopyableValue` copies through `CopyButton`; its button accessible name is now "Copy <label>".
