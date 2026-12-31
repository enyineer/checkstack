---
"@checkstack/gitops-backend": patch
"@checkstack/gitops-common": patch
"@checkstack/backstage-common": patch
---

Changing the server address of a GitOps provider asks for its access token again.

A stored token is not sent to a new address. People who may use stored secrets can still change the address without entering it.
