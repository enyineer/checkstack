---
"@checkstack/scripts": patch
"@checkstack/ai-backend": patch
---

Record the types a test helper passes on from Playwright or Testing Library by
name in the API report, so that an update of those libraries is not reported as
a breaking change. The docs index covers this too. The migration check of the
plugin doctor no longer leaves `drizzle-kit`'s additions visible on arrays.
