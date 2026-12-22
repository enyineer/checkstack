---
"@checkstack/backend": patch
---

A signed-in person is no longer treated as signed out when the database is slow or away. A failed session lookup was answered with 401, and a public page was answered as if to a guest. It is now a 503 with `Retry-After`, which the app and API clients try again.
