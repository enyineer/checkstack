---
"@checkstack/backend-api": minor
---

Script errors no longer show the temporary scratch path: `scrubScratchPaths` replaces it, `user.mjs` reads "your script", and a syntax error names its line and column.
