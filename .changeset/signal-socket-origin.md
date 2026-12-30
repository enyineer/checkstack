---
"@checkstack/backend": patch
---

The live-update WebSocket (`/api/signals/ws`) accepts a browser page only from the address Checkstack is served on or from an origin the HTTP API allows (`BASE_URL`, a custom domain, the dev server). Clients without an `Origin` header are not affected.
