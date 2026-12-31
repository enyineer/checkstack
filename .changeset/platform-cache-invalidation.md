---
"@checkstack/backend": patch
"@checkstack/cache-utils": patch
---

A change to the anonymous role's access rules now applies at once, also while another request is loading the old rules. An invalidation now stops running loads of every cached scope of a plugin in the same process.
