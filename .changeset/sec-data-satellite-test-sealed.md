---
"@checkstack/satellite-backend": patch
---

Seal satellite "Test now" requests and results in the shared cache with the platform secret encryption (`ENCRYPTION_MASTER_KEY`). The request carries the check's resolved secrets; they no longer sit in clear in Redis or any other cache backend between pods. An unsealed cache entry is refused.
