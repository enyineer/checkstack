---
"@checkstack/ui": minor
"@checkstack/auth-frontend": patch
---

`PageHeader` and `PageLayout` take an optional `leading` element that is shown
in place of the page icon (for example a user's avatar). `PageLayout` now builds
one header for its loading, access-denied and loaded states.

The Profile page uses the shared `PageLayout` header (with the avatar initial in
the `leading` slot) instead of a hand-built one, so it gets the same responsive
layout as every other app page.
