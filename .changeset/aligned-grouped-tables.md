---
"@checkstack/ui": minor
"@checkstack/automation-frontend": patch
---

`DataTable` gains `fixedLayout`, which sizes columns from each column's `headClassName` width instead of the cell contents, so tables stacked one per group line up. The automations list uses it, so its columns no longer change width from one group to the next.
