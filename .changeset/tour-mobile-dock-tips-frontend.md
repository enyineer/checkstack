---
"@checkstack/tips-frontend": patch
---

Fix the guided tour on phones and tablets. The tour no longer covers the page: it is a bottom dock you can fold to one row, and the page stays visible and usable. "Show me where" now always answers: it folds the tour, opens the navigation drawer and unfolds the group when the entry lives there, and rings the entry above the drawer (closing the drawer or pressing the entry clears the ring). A step whose element is nowhere says "This is on another page." with "Open it" instead of showing nothing. `check:tour` fails a step anchored on a Settings navigation entry, which cannot be revealed from another page.
