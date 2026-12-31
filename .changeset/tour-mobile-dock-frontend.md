---
"@checkstack/frontend": minor
---

The shell shows a right-hand panel that declares `mobilePresentation: "bottom-dock"` as an opaque, non-modal card at the bottom edge below `lg` (no backdrop, at most 45% of the viewport, safe-area aware, collapsible to one row, Escape closes), and pads the page by the dock's height so nothing hides behind it. It provides `useShellNavigation()`: revealing a sidebar entry opens the phone navigation drawer and unfolds the group that holds the entry (without touching the person's saved folds), and shows the full list instead of the 88px rail while the entry is revealed.
