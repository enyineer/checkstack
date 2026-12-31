---
"@checkstack/backend": patch
---

When the database fails while a server follows a change of the cache settings, the server keeps its cache and tries again. Before, it ran without a cache until the next restart.
