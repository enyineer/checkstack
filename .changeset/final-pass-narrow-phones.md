---
"@checkstack/ui": patch
"@checkstack/catalog-frontend": patch
"@checkstack/maintenance-frontend": patch
---

Lists and editors fit a 320 px wide phone.

- The toolbar of a Markdown field takes a line of its own instead of four short ones beside "Write" and "Preview".
- A long group name in the systems list is cut inside its card; it ran past the edge of the screen.
- The number of systems in a group no longer touches "1 down, 2 degraded", and the group name keeps its width.
- The time labels under a health check strip do not overlap: a phone shows every second one.
- The reason why "Edit" is disabled stands below the buttons of a card, not in a column of two words.
- The time range of a maintenance window wraps inside its card.
