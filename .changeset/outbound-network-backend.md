---
"@checkstack/outbound-proxy-backend": major
---

The outbound-proxy plugin now provides the platform's verified download service (`outboundNetworkRef`), applies the configured trusted certificates to ALL outbound HTTPS (the guarded fetch, `createExternalFetch` and the process-wide `fetch`, per request, so a change applies on every instance without a restart), serves the download, mirror-rule and TLS tests, certificate inspection and the offline bundle export, and hosts the pinned-artifact extension point.

Mirror rule credentials name a platform secret: naming one is authorized like a `${{ secrets.NAME }}` reference (outbound network manage rule or the secret-reference rule, plus the caller's read scope) and refused when the secret does not exist. A certificate must parse as X.509.

BREAKING CHANGES:
- The plugin now needs the secrets and cache platform services at init and depends on `@checkstack/secrets-common`, `@checkstack/cache-api` and `@checkstack/cache-utils`.
- Update checks and usage reports no longer read the proxy settings themselves: they use `outboundNetworkRef.externalFetch`.
