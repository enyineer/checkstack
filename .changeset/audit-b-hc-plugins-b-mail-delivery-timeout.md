---
"@checkstack/healthcheck-mail-roundtrip-backend": patch
---

Mail delivery checks wait as long as they are set to.

The check timeout now defaults to 2 minutes, so it no longer ends a check before the default delivery wait of 1 minute is over. A check with a shorter timeout says so when it had to stop waiting. A check that is cut off stops sending and looking for its mail.
