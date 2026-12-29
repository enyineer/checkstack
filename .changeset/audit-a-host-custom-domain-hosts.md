---
"@checkstack/backend": patch
---

A status page's own domain serves only that page as soon as `Host` or `X-Forwarded-Host` names it, whatever the other header says. This also applies to live connections. Proxies that rewrite `Host` and set `X-Forwarded-Host` keep working.
