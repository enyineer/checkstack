---
"@checkstack/backend-api": minor
"@checkstack/usage-reporting-backend": patch
---

Add `createExternalFetch` to `@checkstack/backend-api`: a fetch for calls to the public internet that adds no Checkstack auth header, applies a configured egress proxy (falling back to the `HTTPS_PROXY` / `NO_PROXY` environment) and enforces a timeout. `egress-proxy-env` now also exports `noProxyExempts`.

Fix the usage report leaking a service credential: it was sent through `coreServices.fetch`, which adds the internal service JWT `Authorization` header to the request to the public usage endpoint. It now goes through `createExternalFetch` with the proxy settings read from `@checkstack/outbound-proxy-common`.
