---
"@checkstack/status-page-backend": patch
"@checkstack/status-page-common": patch
---

Verifying a custom domain only counts for the domain and token that were checked. Subscribing twice at once no longer fails, and the hourly subscription limit holds under load. While public status pages are switched off, subscribers get no mail and can still unsubscribe.
