---
"@checkstack/outbound-proxy-common": major
---

Turn the outbound proxy settings into "Outbound network": next to the proxy and bypass list the settings now hold extra trusted certificates (`trustedCertificates`, public PEM only), ordered mirror rules (`mirrorRules`: URL prefix, mirror prefix, optional secret NAME for credentials sent as Basic or Bearer, enabled) and `allowDirectFallback`. The stored settings move to version 2; a stored version 1 value (proxy and bypass list) migrates unchanged with empty certificates, no rules and fallback on, so existing installs keep working.

The contract gains `planDownload`, `testDownload`, `testMirrorRule`, `testTlsHost`, `inspectCertificates`, `describeTrustedCertificates`, `listOfflineArtifacts` and `exportOfflineBundle` (all platform-admin only). New pure helpers: PEM splitting and validation that refuses private keys, certificate expiry classification, mirror rule matching and download planning, download error kinds with hints, the pinned-artifact schema and the offline bundle manifest and script builders.

BREAKING CHANGES:
- `OutboundProxySettings` and `outboundProxySettings.default` have the three new fields (the defaults are an empty list, an empty list and `true`).
- The settings page is labelled "Outbound network" (the page id and route `/settings/outbound-proxy` are unchanged); the plugin title and access rule description changed accordingly.
