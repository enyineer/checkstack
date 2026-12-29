---
"@checkstack/backend": patch
---

While an instance shuts down, requests and queue jobs in progress can still call the API of their own instance, so they finish instead of failing. Connections from outside are refused as before. `INTERNAL_URL` is documented with its real default, `http://localhost:3000`.
