---
"@checkstack/healthcheck-backend": patch
---

GitOps health check writes use the same write path as the API: assignments now resync satellites, recompute the system rollup (closing SLO downtimes) and broadcast; unassigning and deleting a check also recompute rollups and notify satellites. Two collectors of the same type in one GitOps `Healthcheck` no longer share an entry id or secret; existing entries keep their ids.
