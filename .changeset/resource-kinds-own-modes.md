---
"@checkstack/backend": patch
"@checkstack/healthcheck-common": patch
---

The Teams resource type picker lists only types that can actually be granted. Rules gated only through a parent (`parentScope`) or marked `global` no longer show up as grantable types, which removes entries such as "Home", "Published", "Wall" and "Settings". The health check status rule is labelled "Health check status", so it no longer reads like the health check resource.
