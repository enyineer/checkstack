---
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/secrets-frontend": minor
---

A mirror rule no longer says its secret is gone when the list of secrets is
loading or could not be read. `useSecretNames` now returns `loaded`.
