---
"@checkstack/backend": minor
---

Pass the settings `beforeChange` hook through `env.registerSettings`, and download plugin tarballs and registry metadata (npm, GitHub) through `createExternalFetch`, so the configured proxy and trusted certificates apply to plugin installs.
