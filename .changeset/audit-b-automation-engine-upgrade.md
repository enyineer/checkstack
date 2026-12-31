---
"@checkstack/backend": patch
---

Keep tables readable and writable while an upgrade fills a new column of a large table. Each migration is now committed by itself, unless its plugin names several that belong together.
