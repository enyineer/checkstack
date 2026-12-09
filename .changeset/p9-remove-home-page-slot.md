---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
---

Remove the deprecated `HomePageSlot`.

BREAKING CHANGES:
- `@checkstack/frontend-api` no longer exports `HomePageSlot`, and Home no longer offers a filler of it as an extra "Home page" view. Contribute a `HomeViewSlot` view instead.
