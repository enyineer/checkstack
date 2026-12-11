---
"@checkstack/frontend-api": patch
"@checkstack/frontend": patch
"@checkstack/auth-frontend": patch
---

A page load sends each read once. The runtime config is fetched once, plugin-client reads no longer take the abort signal (so the app's remount does not cancel and repeat them), and the account menu caches its account lookup.
