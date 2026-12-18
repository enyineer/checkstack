---
"@checkstack/outbound-proxy-backend-api": minor
---

New package: the contract of the outbound network service. `outboundNetworkRef` gives a backend plugin `fetchVerified` (a streamed, mirror-aware, proxy-aware download with retries, resume and SHA-256 and size verification, failing with a typed `DownloadError`), `planDownload` and `externalFetch` (a proxy and trust aware fetch for small unpinned calls). `pinnedArtifactExtensionPoint` lets a feature list the files it downloads for the offline bundle export.
