---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ai-backend": patch
---

A connected app can change things with only the rules it names. It asks for `checkstack:level:safe` or
`checkstack:level:all` together with its rules (for example `catalog.system.manage`). Before, every level that allowed
changes also stood for every rule, so an app that asked for a few rules only got a read-only connection. The consent
page and the list of connected apps say that such an app is limited to what it named.
