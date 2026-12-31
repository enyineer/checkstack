---
"@checkstack/healthcheck-http-backend": patch
---

HTTP checks only request web addresses.

A URL that does not start with `http://` or `https://` after its templates are filled in fails the check with a clear message, with and without a proxy.
