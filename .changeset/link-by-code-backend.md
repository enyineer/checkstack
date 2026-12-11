---
"@checkstack/backend": patch
"@checkstack/backend-api": patch
---

`RpcContext.responseHeaders` is now populated for `/api/*` and `/rest/*` calls and merged onto the response, as its documentation always described. Each `set-cookie` is appended separately. As a result, the correlation id echo (`x-correlation-id`) now reaches clients too.
