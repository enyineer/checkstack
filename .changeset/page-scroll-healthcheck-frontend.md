---
"@checkstack/healthcheck-frontend": minor
---

The docked Test panel measures the scroll container through the shared shell-scroll helper instead of walking up to the nearest `overflow-y: auto` ancestor, so it is correct whichever element scrolls the page.
