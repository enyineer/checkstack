---
"@checkstack/healthcheck-backend": minor
---

Health-check configurations announce `core.resource.created|updated|deleted` for `healthcheck.healthcheck` (ids and `changedFields` only) from every write path: create, create-and-assign, update, delete, pause and resume, assignment add and remove (an `updated` with `assignments`), through the RPC router, the GitOps `Healthcheck` kind and its `System.healthchecks` extension (one shared write path). A satellite removal that rewrites check defaults or assignments, and the boot-time backfill that moves inline secrets into the secret store, announce `updated` too. Nothing is announced for a failed write, an update that changed nothing, pausing an already paused check, or deleting a missing check.
