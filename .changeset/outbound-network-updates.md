---
"@checkstack/updates-backend": minor
---

The update check reaches the releases endpoint through the outbound network service (proxy, trusted certificates and, when a rule covers the URL, the mirror) instead of reading the proxy settings itself.
