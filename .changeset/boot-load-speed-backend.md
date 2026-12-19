---
"@checkstack/backend": patch
---

Serve the frontend with correct HTTP caching: content-hashed `/assets/*` are `immutable` for a year, the HTML shells, root files and un-hashed plugin files are `no-cache` with a deterministic content `ETag` (`304` on `If-None-Match`), and a missing `/assets/...` file is a `404` instead of the SPA `index.html`. The runtime-plugin asset lookup is cached on the shared platform cache and invalidated on plugin install, update and uninstall.
