---
"@checkstack/healthcheck-tls-backend": patch
"@checkstack/healthcheck-execution": minor
"@checkstack/healthcheck-backend-api": minor
---

The TLS check applies "Minimum days before expiry", and can check a server by IP address.

- A certificate with fewer days left than **Minimum days before expiry** makes the check unhealthy, with or without the certificate item. The setting was shown but had no effect. Its default is 30 days: a check of a certificate that is renewed 30 days before its end can turn unhealthy shortly before the renewal. Lower the setting in that case, for example to 14.
- A host given as an IP address works. Before, the connection failed because an address was sent as the server name.
- Plugin authors: a strategy can return `connectionProblem` with its connection when its own settings find the connection unhealthy.
