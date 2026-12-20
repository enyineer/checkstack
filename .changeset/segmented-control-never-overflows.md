---
"@checkstack/ui": patch
---

`SegmentedControl` is never wider than its container. When its segments do not fit the available width (a phone, a narrow column) it renders the same choice as a dropdown with the same options, disabled state, titles, accessible name and `onValueChange`, and returns to segments once they fit again. It measures the segment row (with a few pixels of hysteresis against resize loops) before paint, and keeps segments where there is no layout (tests, no `ResizeObserver`). `segmentedFits` is exported as the pure fit decision. `LocaleTabs` now scrolls sideways instead of overflowing when it has more languages than room.
