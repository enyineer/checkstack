---
"@checkstack/ui": minor
"@checkstack/catalog-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/automation-frontend": patch
---

Wide tables are easier to scroll sideways. Every table scrolls inside the new `TableScroller`: its horizontal scrollbar sticks to the bottom of the screen while the table continues below, the scroll area can be focused and scrolled with the arrow keys, and an edge line shows that more columns are hidden. `Table` takes an optional `scrollLabel` that names the scroll region.
