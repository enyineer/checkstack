---
"@checkstack/catalog-backend": patch
---

GitOps System, Group and Environment writes now go through the same catalog write service as the API, so they apply every side effect: entity tombstones and the cleanup other plugins do from them, `catalog.created` / `catalog.deleted` triggers, notification resources, cache invalidation, the `catalog.changed` broadcast and the environment-deleted hook. A duplicate system name fails the sync with a clear error, and a tracked object deleted outside GitOps is created again.
