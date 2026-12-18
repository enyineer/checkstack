---
"@checkstack/backend-api": minor
---

Platform-wide TLS trust and proxy for outbound requests: `setOutboundTrustProvider` / `resolveOutboundCa` add configured certificates to the system roots on every HTTPS request of the guarded fetch (including its pinned transport) and `createExternalFetch`; `installGlobalFetchTrust` does the same for the process-wide `fetch`; `setOutboundProxyProvider` lets `createExternalFetch` use the proxy configured in the UI when no proxy is passed (the `HTTPS_PROXY` environment stays the fallback). `resolveEgressProxy` is exported. `env.registerSettings` takes a `beforeChange` hook (patch, stored value, caller, request context) to authorize or validate an update before it is stored.

Behavior note: `createExternalFetch` without an explicit `proxyUrl` / `noProxy` now uses the proxy configured in Settings > Outbound network before falling back to the `HTTPS_PROXY` environment.
