---
title: "Data tables"
description: "The shared DataTable component in @checkstack/ui: columns by meaning, a layout that follows the width of the list, cards, search, filters and sorting."
---

Every list in Checkstack renders through one component: `DataTable` from `@checkstack/ui`. You say what a row is - its name, its status, its facts, its actions - and the table draws it as columns or as cards, whichever fits. Sorting, search, filters and the empty states come with it.

## When to use it

Use `DataTable` for any homogeneous list of records shown as aligned columns - systems, health checks, users, runs, providers, and so on. For card galleries, pickers, editors, and stat strips (heterogeneous or form-like surfaces), keep the purpose-built layout - a grid adds no value there.

## Columns by meaning

Columns are slots, not a list in display order. The table always shows status, name, facts, actions, in that order, and builds the card from the same slots.

```ts
export interface ListColumns<TData> {
  name: ListNameColumn<TData>;
  status?: ListStatusColumn<TData>;
  facts?: readonly ListFactColumn<TData>[];
  actions?: (row: TData) => RowActionSet | undefined;
}

export interface ListFactColumn<TData> {
  id: string;
  /** Plain text: the column heading, and the label on the card. */
  header: string;
  cell: (row: TData) => React.ReactNode;
  /** When space runs out, "low" goes first, then "medium". "high" stays. */
  priority: "high" | "medium" | "low";
  /** Show it on the card. A card has room for three. */
  card: boolean;
  /** In rem. Default "8rem". */
  width?: `${number}rem`;
  numeric?: boolean;
  sortValue?: (row: TData) => string | number | null | undefined;
  searchValue?: (row: TData) => string;
}
```

A list without a name, or a fact without `priority` or `card`, does not compile, because such a list could not become a card.

```tsx
import { DataTable, ListEmptyState, teamColumn, timeColumn, type ListColumns } from "@checkstack/ui";

const columns: ListColumns<Service> = {
  status: { value: (s) => ({ status: s.status, word: STATUS_WORD[s.status] }) },
  name: { text: (s) => s.name, to: (s) => serviceHref(s.id) },
  facts: [
    { id: "region", header: "Region", priority: "high", card: true, cell: (s) => s.region },
    teamColumn({ teams: (s) => s.teamNames }),
    timeColumn({ id: "lastRun", header: "Last run", value: (s) => s.lastRunAt }),
  ],
  actions: (s) =>
    canManage(s.id)
      ? {
          primary: { kind: "edit", to: editHref(s.id) },
          more: [{ kind: "delete", onClick: () => remove(s) }],
        }
      : undefined,
};

<DataTable
  data={services}
  columns={columns}
  noun={{ singular: "service", plural: "services" }}
  getRowId={(s) => s.id}
  emptyState={<ListEmptyState resource="services" />}
/>;
```

- `name` searches and sorts by its text. It takes the spare width and wraps to two lines. `to` makes it a link, `description` adds one muted line, `badge` (a severity, "Managed in Git") sits next to it. The search reads `text` only; add what else it should find, such as the description, with `searchValue`. Set `identifier` when the name is an identifier such as a cache key: it is then set in monospace.
- `status` takes a status and a word. Use `cell` instead of `value` for a status that needs its own component.
- The columns of the slots are always headed "Status" and "Name", and the heading of the actions is there for screen readers only. A row that shows the name of something else says whose with `nameOf`: a run is headed "Automation".
- `teamColumn` and `timeColumn` are the facts most lists share. Pass any field of a fact to override its default.
- `actions` returns one `primary` action (an icon in the table, a labeled button on the card) and the rest in `more` (the "..." menu). Return `undefined` for a row without rights; the column disappears when no row has an action. `disabledReason` turns an action off and says why.

`noun` names what the list holds, and the table writes every sentence about it: the search box ("Search services"), the count above the list ("12 services", "3 of 12 services" while filtered), "No services match" and the accessible name of the list. A filter starts with "Any" and its label ("Any region"). There is no prop for other words.

Facts have one order: what the row belongs to, the owning team, then the time. A severity is not a status: show it as the `badge` of the name, or as a fact of its own.

Write no column with the heading "Actions", "Owner" or "Title": `bun run check:ui-kit` fails on it.

Strings sort locale-aware and case-insensitively (so `item 2` precedes `item 10`); numbers sort numerically; `null`/`undefined` always sort last. A header sorts from two rows up. Pass `sortable={false}` when `data` is one page of a longer list, where sorting would only order that page.

> [!IMPORTANT]
> A table setting (the sort, a filter in the address) is kept by column id. When you change a list, keep the ids: `name`, `status`, or the `id` you gave the slot.

## With or without a card

A list that is the only content of a page or tab stands on the page itself, without a card and without a second title. Put it into a `SectionCard` only when it is one of several sections. `scripts/data-table-lists.test.ts` fails on a lone list in a card.

## How the layout is chosen

The table measures its own width, never the width of the screen. A list beside an open menu, in a settings page or in a drawer therefore gets the layout that fits there:

1. Every column.
2. Without the `priority: "low"` facts.
3. Without the `priority: "medium"` facts.
4. Cards, side by side when there is room. Below 900 px a list is always cards.

It takes the first step whose declared widths fit, and goes one further when the drawn table still overflows, for example because of a long unbroken word. The actions stay at the right edge in every step, and a list never scrolls sideways. The Storybook check (`bun run storybook:test` in `core/ui`) fails on one that does.

A card shows the name on up to two lines, the status, up to three facts with their labels, the primary action as a labeled button and the "..." menu. Above the cards you find what the table header offers: the sort order and "Select all".

## Selection

Pass `selection`. The table draws the checkboxes, on cards too:

```tsx
<DataTable
  /* ... */
  selection={{ selected, onSelectedChange: setSelected, canSelect: (s) => canManage(s.id) }}
/>
```

`selected` is a set of row ids. "Select all" adds or removes the rows on screen and leaves rows a filter hides as they are.

## The row above the table

It always has the same order: the view switch, search, filters, and a button that clears them. The button names what is active: "Clear search", "Clear filters" or "Clear search and filters".

`view` switches between sets of rows ("Open", "Closed", "All"). Use it instead of a `SegmentedControl` in the page header, which is far from the rows it changes; `scripts/data-table-lists.test.ts` fails on that.

```tsx
<DataTable
  /* ... */
  view={{
    ariaLabel: "Which alerts to show",
    options: [
      { value: "open", label: "Open", count: open },
      { value: "all", label: "All" },
    ],
    value: view,
    onValueChange: setView,
  }}
/>
```

## Empty and filtered

The table tells the two apart, so you write only the first:

- **No rows, no filter**: `emptyState`. The search box and the filters are gone, because there is nothing to search. The view switch, `filterExtras` and `toolbar` stay, because they may bring rows back.
- **A filter matches nothing**: "No services match" with a button that names what it clears. Never write this yourself. `noResultsHint` adds one line about what else hides rows, for example "Resolved incidents are hidden."

When something outside the table narrows `data` (a system filter in the page, a search above some tabs), pass `narrowed`, and `onClearFilters` to undo it. Otherwise the table takes an empty `data` for "none yet". A list that is not a table shows the same state with `NoResultsState`:

```tsx
<NoResultsState
  resource="systems"
  onClear={filters.clear}
  active={{ search: query !== "", filters: status !== "all" }}
/>
```

## Sideways scrolling

A list becomes cards instead of scrolling (see above). A raw `Table` scrolls sideways inside a `TableScroller` when it is wider than its column. You do not wire anything up. It keeps one page scroll and makes the sideways scroll reachable on a long table:

- The horizontal scrollbar sticks to the bottom of the screen while the table's own bottom is off-screen, so a mouse user does not have to scroll to the end of the table first. Once the table ends, the scrollbar sits right under it.
- The scroll area is a named, focusable region while it overflows, so keyboard users scroll it with the arrow keys.
- A solid edge line shows that more columns are hidden to the left or right.

`DataTable` names its own region. When you use the plain `Table`, name the region with its `scrollAriaLabel`. Wrap a raw `<table>` (for example rendered markdown) in `TableScroller` yourself:

```tsx
import { TableScroller } from "@checkstack/ui";

<TableScroller ariaLabel="Error codes">
  <table className="w-full text-sm">...</table>
</TableScroller>
```

> [!WARNING]
> Do not put a table inside a wrapper with `overflow-hidden` or `overflow-x-auto`: it traps the sticky scrollbar. Use `overflow-clip` for rounded corners. Development builds log a warning naming the wrapper, and `scripts/table-scroller.test.ts` fails on a raw `<table>` without `TableScroller` or a table in an `overflow-x-auto` wrapper.

## Row click

`onRowClick` opens the row from its empty cell space only. A click or Enter on a control inside the row (a link, a button, a checkbox, a menu item) keeps that control's meaning and never also opens the row (`isOwnControl` in `@checkstack/ui`), so cells do not need `stopPropagation` wrappers. A menu rendered in a portal counts as someone else's control too.

## Row actions

In a `DataTable`, describe actions as data in the `actions` slot (see above). Everywhere else, render the same set with `RowActionCluster`, so a row looks the same in every list:

```tsx
<RowActionCluster
  name={row.name}
  set={{
    primary: { kind: "edit", onClick: () => onEdit(row) },
    more: [
      { label: "Pause", icon: Pause, onClick: () => onPause(row.id) },
      {
        kind: "delete",
        disabledReason: row.locked ? "Managed in Git" : undefined,
        onClick: () => onDelete(row.id),
      },
    ],
  }}
/>
```

For an action many lists have, name its `kind`: `edit`, `duplicate`, `open`, `resolve`, `delete`, `remove`, `revoke` or `uninstall`. The kit brings the icon, the word and the color, so "Edit" is the same pencil everywhere. An action of your own brings its `label`, one verb ("Pause"), and its `icon`, the lucide component and not an element. The row's name is added for screen readers. `tone: "danger"` tints an action red and never makes it a filled button. Pass `labeled` for a card, where a pointer cannot hover for a tooltip: the button then shows its label and an action that is off says why in words.

## Filtering

A facet is a "narrow by one dimension" control - status, severity, type, team. The table renders them beside the search box, applies them, and offers to clear them once anything is constrained.

### Filterable columns (the default)

Filtering joins sorting and searching on the column contract: providing `filterValue` on the status or a fact is what makes it filterable, with no separate boolean flag.

```tsx
{
  id: "severity",
  header: "Severity",
  priority: "high",
  card: true,
  cell: (a) => <SeverityBadge severity={a.severity} />,
  sortValue: (a) => severityRank[a.severity],
  filterValue: (a) => a.severity,          // <- the column is now filterable
  filterOptions: SEVERITY_OPTIONS,         // omit to derive from the data
  filterKind: "pills",                     // optional; defaults to a select
}
```

Declare it here rather than in a standalone facet whenever a single column owns the dimension. The column already reads the row for `sortValue` and renders it in `cell`, so the value is stated ONCE and the badge, the sort and the filter cannot drift apart.

This colocates the DECLARATION, not the rendering. Every filter - column-derived or standalone - renders in one shared bar above the table, in column order; a column's control does not appear at its header. That is deliberate: a single row is one place to scan, it is the only thing that works for filters no column owns, and it collapses onto a narrow viewport without crowding the sort affordances.

`filterOptions` is optional. Omit it and the options are **derived from the distinct values present in `data`**, sorted and labeled by the raw value. Declare it when:

- the raw values are not what a person should read (`authenticated` -> "Signed-in users"),
- the order carries meaning (severity by impact - deriving sorts alphabetically into critical / info / warning), or
- an option must stay on offer even when no row currently has it.

Options are always derived from the **full** `data`, never from what is currently visible. Reading them off the filtered rows would let selecting one option delete every other option, stranding you with no way back.

Use `filterLabel` when the control needs another label than the column's `header`. The first option is "Any" and that label ("Any severity"). "All" is kept for scopes ("All environments").

### Facets no column owns

The standalone `facets` prop stays for a dimension no single column can express - one matching several values per row, or shared across two row types:

```tsx
<DataTable data={systems} columns={columns} noun={noun} getRowId={(s) => s.id} facets={[groupFacet]} />
```

Column-derived facets render first, in column order, followed by these. Everything is ANDed with the free-text search.

An `id` doubles as the URL parameter name, so keep it short and URL-safe. A row whose value matches no offered option is simply never shown while that facet is constrained, and a facet the table does not declare is ignored - so a stale link degrades to "less filtered" rather than to an empty table nobody can explain.

Do NOT pre-filter `data` yourself and hand the table the survivors: an empty `data` means "none yet" to the table. If the server or the page has to filter, pass `narrowed`.

### Pills, and when to color them

`kind: "pills"` renders a segmented row instead of a dropdown - right for two or three short options worth seeing at a glance, wrong for a dozen. An option may carry a `status`, applied only while that option is selected:

```ts
{
  id: "status",
  label: "Status",
  kind: "pills",
  options: [
    { value: "healthy", label: STATUS_WORD.up, status: "up" },
    { value: "failing", label: "Failing", status: "down" },
  ],
}
```

Reserve `status` for a dimension that genuinely IS a status. On a health surface green and red are the product's vocabulary, and a selected "Failing" that looks identical to a selected "Up" throws that away. Leave it unset for everything else - a neutral selected state is right for "enabled/disabled", and coloring those dilutes the tones that mean something. Tone is presentation only; it never affects matching.

### Searchable filters

`kind: "search"` renders the dropdown with a search field on top. Use it when a reader would have to scroll the options: every check type, every system. The state and the URL parameter are the same as for a select.

```ts
{ id: "system", label: "System", kind: "search", options: systemOptions }
```

Two options must never read alike: a reader cannot choose between them. Add what tells them apart to the label, or merge them into one option.

### Disabling a facet

A dimension whose data source is not installed yet keeps its control, disabled, with a reason:

```ts
{
  id: "health",
  label: "Health",
  options: HEALTH_OPTIONS,
  disabled: !healthEnabled,
  disabledReason: "Health filtering becomes available once a health source is installed",
  value: (system) => resolveHealth(system),
}
```

Prefer this to dropping the facet from the array. A present-but-unavailable control says the capability exists and what would unlock it; an absent one says nothing. Disabling also keeps the parameter declared, so a selection arriving on a shared link is preserved - and it still constrains, because disabling stops the operator *changing* the selection, not the selection itself.

### Facets the table cannot apply

A surface sometimes owns a control the facet model cannot apply: a row that belongs to several groups or carries several tags has no single `value`, and one bar may filter two different row types at once (the catalog's toolbar narrows both systems and groups). Such a surface passes `DataTableFacetControl`s - a facet without the row accessor - and keeps its own matching:

```tsx
const controls: DataTableFacetControl[] = [
  { id: "group", label: "Group", options: groupOptions },
  { id: "tag", label: "Tag", options: tagOptions },
];

<DataTableFilterBar
  filters={filters.state}
  onFiltersChange={filters.setState}
  onClear={filters.clear}
  facets={controls}
  noun={{ singular: "system", plural: "systems" }}
  count={{ shown: matching.length, total: systems.length }}
/>;
```

`count` writes "12 systems", or "3 of 12 systems" while a filter hides some. A `DataTable` passes it to its own bar; a surface with a bar of its own passes it itself.

Read the selections back with `parsedFacetValue` (or `filters.debounced.facets`) and apply them in your own `.logic.ts` matcher. A `DataTableFacet<TData>` *is* a control, so a table's facets keep working with the bar unchanged. Reach for this only when the accessor genuinely cannot be written - a single-valued dimension belongs in `facets`, applied by the table.

### Where the filter state lives

By default the table owns the state internally, which is right for a simple list. Reach for `useDataTableFilters` when the state has to be **observable**:

```tsx
const filters = useDataTableFilters({ facetIds: ["status", "severity"] });

<DataTable
  data={rows}
  columns={columns}
  noun={noun}
  getRowId={(r) => r.id}
  facets={facets}
  filters={filters.state}
  onFiltersChange={filters.setState}
  onClearFilters={filters.clear}
/>;
```

The hook persists to the URL, so a filtered view is shareable, survives a reload, and comes back intact after following a row into its detail page. It also hands the page `filters.active`, which is what you need to gate a control that a filtered view makes ambiguous - reorder arrows, for instance, whose neighbor may be hidden.

Pass `paramPrefix` when a page has two filtered tables, so they do not fight over `q`. Use `filters.debounced` when *you* run the filtering (a server-side query input, or a list that is not a `DataTable`); a plain table wants `filters.state`, since it debounces internally.

For a list surface that is not a table at all, render `DataTableFilterBar` directly with the same state, so a card grid filters identically to a table. Its `children` slot takes controls that belong in that row but are not row filters - a density toggle, a date range - so they stay beside the filters instead of forming a second bar.

## Surface and toolbar

The table is wrapped in an opaque, bordered `bg-card` panel by default, so it stays readable over any page background. Inside another box, say which kind of box it is:

| `surface` | Use it |
| --- | --- |
| `true` (default) | On the page itself |
| `false` | Inside a section or card WITH padding, such as a `SettingsSection`. The search bar and the cards line up with the rest of the section. |
| `"flush"` | Inside a card WITHOUT padding, which the table fills from edge to edge. The search bar and the cards bring their own distance. |

Use `toolbar` for ACTIONS beside the filters - an "Add" button, an export. It is right-aligned, away from the controls.

Use `filterExtras` for a CONTROL that belongs with the filters but is not a facet: a date range, a density toggle, or a boolean that WIDENS the list ("Show resolved") and so cannot be a facet, since a facet narrows. It renders inside the filter row, next to the facets. Putting such a control in `toolbar` strands it at the far edge of the page, reading as unrelated to the filters it belongs with.

> [!NOTE]
> Reach for `facets` before `toolbar` for any "narrow the rows" control. Hand-rolled filter bars are what this API replaced: they had drifted into six different renderings of the same select and three different "show everything" sentinels. For the state of a list without rows, use `ListEmptyState` / `EmptyState` - see [List states](/checkstack/developer-guide/frontend/list-states/).
