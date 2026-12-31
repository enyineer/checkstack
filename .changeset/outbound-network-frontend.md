---
"@checkstack/outbound-proxy-frontend": minor
---

Rework the page into "Outbound network" (Settings > Platform): Proxy, Trusted certificates (paste or upload PEM, subject, issuer, fingerprint and validity with expired and soon-expiring warnings, a private key is refused), Mirrors (ordered rules, presets for Artifactory, Nexus, GitHub releases and Hugging Face, a secret picker for credentials, a per-rule test), Upstream fallback, Test a download URL (the effective URL chain with a probe per URL, and a TLS test of a host), and the Offline bundle export (manifest and verifying script). Usable on a phone.
