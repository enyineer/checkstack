---
"@checkstack/backend": patch
---

A request that fails because the database is slow or away answers 503 (try again) instead of 500, on both API formats. This includes the questions every page asks first about what the caller may see.
