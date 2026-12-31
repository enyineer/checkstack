---
"@checkstack/outbound-proxy-common": minor
"@checkstack/outbound-proxy-backend": minor
"@checkstack/outbound-proxy-frontend": minor
---

Add the `outbound-proxy` platform plugin: it owns the egress proxy settings (proxy URL plus a no-proxy list) for calls to the public internet and serves them at **Settings > Platform > Outbound proxy**. The proxy URL is a write-only secret. The `HTTPS_PROXY` / `NO_PROXY` environment variables are the fallback.

The proxy belongs to neither the update check nor usage reporting, so it has its own plugin and page; both features read `outboundProxySettings` from it and link to the page.
