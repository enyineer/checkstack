---
"@checkstack/healthcheck-tls-backend": minor
---

The TLS certificate item exposes the negotiated `protocol` and `protocolVersion` (assert a minimum with `protocolVersion >= 1.2`), the `cipher` and `hostnameMatch`. OCSP and weak-cipher scanning are intentionally not offered: Bun never delivers the OCSP staple, and its TLS library cannot offer weak ciphers.
