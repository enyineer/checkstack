---
"@checkstack/backend-api": patch
"@checkstack/satellite": patch
"@checkstack/integration-webhook-backend": patch
---

Close the DNS-rebinding window in `createGuardedFetch`. No configuration changes are needed.

- `backend-api`: `createGuardedFetch` now sends each request through a pinned `node:http`/`node:https` transport by default. The host is resolved once, every returned address is validated against the deny list (including IPv6 spellings of a denied IPv4 address), and the connection is made to exactly that validated address, so a short-TTL name can no longer pass the check and then connect to `169.254.169.254` or loopback. The hostname is kept for the `Host` header, TLS SNI and certificate verification, and the returned `Response` behaves like `fetch` (all headers incl. multiple `set-cookie`, streaming body, gzip/deflate/br/zstd decoding, abort via `signal`, redirects re-validated per hop). When an `HTTP_PROXY`/`HTTPS_PROXY` environment proxy applies to the target (and `NO_PROXY` does not exempt it), the request keeps going through `fetch` so proxied deployments keep working. New helper `resolveAndValidateAddresses` returns every validated address for a host.
- `satellite`: the Prometheus pull executor uses the pinned transport in production (previously it always passed the global `fetch`).
- `integration-webhook-backend`: the "Send Webhook" automation action uses the pinned transport in production (previously it always passed the global `fetch`).

HTTP health checks intentionally stay on native `fetch` (HTTP/2 and timing), so a narrow DNS-rebind window remains for health checks only.
