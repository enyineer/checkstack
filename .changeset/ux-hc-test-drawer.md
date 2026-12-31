---
"@checkstack/healthcheck-frontend": patch
"@checkstack/ui": patch
---

The health-check test panel fits a laptop screen.

- Below 1536px the test drawer starts at 40% of the window, can be resized by dragging (or arrow keys on) its top edge and maximised, and keeps its system, environment, "Run from" and Test now on one row. The "graded live" hint is one dismissible line instead of a box.
- While the drawer is open the save bar shrinks to one row, so the editor keeps its room.
- The "Add rule" popover of a picked value flips above the value instead of opening below the screen edge.
- A saved check's per-system status list scrolls after a few rows instead of pushing the editor down.
