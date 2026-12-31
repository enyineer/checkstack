---
"@checkstack/ui": minor
---

Small layout fixes in shared components.

- `Pagination`: on a phone "Page 9 of 24" stands between the arrows. The numbers were wider than the screen, so the page moved sideways.
- `CountPill` and tab counts say what they count, for example "2 failing", instead of a fraction such as "2/5". `problemWord` sets the word.
- `RowActionCluster`: two buttons in a table row stay side by side.
- `Disclosure`: a long label and its summary wrap as two units instead of breaking the summary.
- `PageHeader`: a page whose only action is the "..." menu shows it next to the title on a phone, not in a row of its own.
