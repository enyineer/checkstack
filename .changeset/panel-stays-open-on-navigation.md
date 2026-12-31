---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
"@checkstack/tips-frontend": patch
---

Keep an open right-hand panel open while you navigate. Clicking the sidebar entry the tour highlights closed the tour, because the link's URL left out `?panel=`; the Assistant closed the same way. The shell now carries the open panel to the next page until you close it (Back and Forward still restore the page as it was), and closing it also removes the params it owns.

`ShellRightPanelMetadata` gains `keepParams`: other URL params a panel owns (the tour's `chapter`), carried and cleared together with `?panel=`.
