---
"@checkstack/backend-api": patch
"@checkstack/ai-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/satellite": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/healthcheck-ping-backend": patch
---

Harden outbound-request SSRF guards. No configuration changes are needed; legitimate targets (including internal RFC1918 hosts) keep working.

- `backend-api`: the shared egress guard (`ipInCidr` / `findBlockingCidr`, used by `resolveAndValidateHost`, `createGuardedFetch` and notification egress) now recognizes IPv6 addresses that embed an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe`, IPv4-compatible, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4, Teredo) and also checks the embedded IPv4 against the IPv4 deny ranges, so a blocked IPv4 target can no longer be reached through its IPv6 spelling. `createGuardedFetch` now rewrites the method on redirect exactly like native `fetch` (only POST becomes GET on 301/302; HEAD stays HEAD on 303).
- `ai-backend`: `ai.probeUrl` now matches private ranges through the shared guard (fixing the hex-normalized `[::ffff:169.254.169.254]` bypass) and issues the request through `createGuardedFetch` (redirects still not followed).
- `healthcheck-http-backend`: redirects are still followed (up to 20 hops), but now manually, re-validating every hop against the same egress denylist; `Authorization`/`Cookie` are dropped on a cross-origin hop. Behind a configured proxy, behavior is unchanged.
- `satellite`: the Prometheus pull executor follows redirects through `createGuardedFetch`, re-validating every hop and dropping the bearer token on a cross-origin hop.
- `integration-webhook-backend`: the "Send Webhook" automation action now applies the same default egress policy as the HTTP health check (cloud-metadata, link-local, IPv6 ULA blocked; RFC1918 and loopback still allowed) and re-validates every redirect hop.
- `healthcheck-ping-backend`: a host starting with `-` is rejected (after templating) instead of being passed to `ping`, where it would be parsed as an option.
