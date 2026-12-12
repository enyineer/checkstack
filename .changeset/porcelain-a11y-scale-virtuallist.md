---
"@checkstack/ui": patch
---

Accessibility: `VirtualList`'s scroll region is keyboard-focusable, and `GraduatedScale` / `SloScale` render as a labelled image instead of a `meter` when there is no data (a meter requires a value).
