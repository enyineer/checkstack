---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
"@checkstack/tips-frontend": patch
---

A hard load of `/`, onboarding or any deep link no longer crashes the shell. Host defaults that a plugin replaces later are marked with `placeholderApi(...)`, and `PlaceholderApiBoundary` remounts the app once when the real implementation arrives, so no component renders across the swap.
