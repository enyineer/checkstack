---
"@checkstack/catalog-common": major
"@checkstack/catalog-frontend": minor
---

Every tab of a system page says what it is for when it is empty, and offers the button that adds the first item. A tab you may not read is not shown. When you can see only a part, the tab says "No checks you can see" and never claims that there is nothing.

The header of a system keeps its buttons in one row on a phone, and the rest is behind "...". The preview of a system on the Systems page shows its current problem and the same actions as the page itself.

BREAKING CHANGES:
- `defineSystemTab` needs `emptyState`, and `emptyState` needs `things`, the plural of what the tab lists ("checks").
- `SystemTabState` has two new optional fields, `denied` and `partial`.
