---
"@checkstack/backstage-backend": patch
---

The scheduled Backstage link update reports every provider even when one of them cannot be read, and then fails with the providers that did.
