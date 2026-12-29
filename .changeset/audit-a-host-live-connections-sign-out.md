---
"@checkstack/backend": patch
"@checkstack/signal-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/backend-api": minor
---

Signing out a session or signing out everywhere now also ends its live connection at once, so private notifications no longer reach that device. Connections are also checked every two minutes, which covers expired sessions and deleted accounts.

New hook `coreHooks.signInsRevoked`.
