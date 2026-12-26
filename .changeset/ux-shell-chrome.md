---
"@checkstack/frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/command-backend": patch
"@checkstack/command-common": patch
"@checkstack/command-frontend": patch
"@checkstack/common": patch
"@checkstack/test-utils-frontend": patch
---

App chrome, navigation and accessibility.

- Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
- Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
- No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
- Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
- Settings search doubles as the page picker; the separate mobile picker is gone.
- Sentence case in buttons and headings; dates use the shared formatters.
