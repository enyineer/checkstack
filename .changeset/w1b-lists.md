---
"@checkstack/ui": major
---

Lists now look at their own width. Low-priority columns go first while the actions stay at the right edge, and below 900 px, or as soon as a list does not fit, every row becomes a card with its name, status, up to three facts, one labeled button and a "..." menu. A list never scrolls sideways.

- `DataTable` takes columns by meaning: `columns={{ name, status, facts, actions }}` (`ListColumns`). The card comes from the same columns. A list without a name, or a fact without `priority` or `card`, does not compile. `teamColumn` and `timeColumn` cover the facts most lists share.
- New props: `view` (the view switch, first in the filter row), `selection` (checkboxes in table and cards), `narrowed`, `noResultsHint` and `sortable`.
- A filter that matches nothing says "No systems match" with "Clear filters", never "yet". The new `NoResultsState` shows the same outside a table.
- Without a row and without a filter, the search box and the filters are gone.
- A list sorts from two rows up, and cards can be sorted too.
- `Pagination` shows the current page size even when it is not one of the offered sizes, and counts what it lists (`noun`).
- `RowActionCluster` draws one primary action and a menu from data, the same in every list.
- The body of a `Table` has its own background, so a page backdrop does not show through.

BREAKING CHANGES:
- `DataTable` needs `noun`: pass `noun={{ singular: "system", plural: "systems" }}`.
- `noResultsState` is gone. The table shows "No systems match" by itself; use `noResultsHint` for one extra line.
- The column field `desktopOnly` is gone. Use `priority: "low"`.
- The "Clear" button of the filter row is now called "Clear filters". Change tests that look for the old name.
