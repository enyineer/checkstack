---
"@checkstack/healthcheck-tls-backend": patch
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend-api": minor
---

The TLS check applies "Minimum days before expiry", and can check a server by IP address.

- A certificate with fewer days left than **Minimum days before expiry** makes the check unhealthy, with or without the certificate item. The setting was shown but had no effect. New checks start at 7 days. Existing checks keep the value they were saved with, usually the former default of 30: such a check can turn unhealthy shortly before a certificate that is renewed 30 days before its end is replaced. Lower the setting in that case, for example to 7.
- A host given as an IP address works. Before, the connection failed because an address was sent as the server name.
- Plugin authors: a strategy can return `connectionProblem` with its connection when its own settings find the connection unhealthy.
