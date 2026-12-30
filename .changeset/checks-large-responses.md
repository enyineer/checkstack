---
"@checkstack/healthcheck-http-backend": patch
"@checkstack/healthcheck-http-common": patch
"@checkstack/healthcheck-container-backend": patch
---

An HTTP check no longer fails when a server answers with a very large body: status, timing and headers are still recorded, and a multi-step check says when a body rule was checked on the start of the body only.
