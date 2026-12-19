---
"@checkstack/triage-backend": minor
---

Wall links re-validate the creator's current access on every read (narrowing the visible systems, or revoking the link when nothing is left) and rate-limit `unavailable` answers per client through a new `triage_wall_link_probes` table (new migration). Add a recurring sweep for expired acknowledgements and snoozes, clean a deleted system's state through the directory's `onSystemDeleted`, carry incident references on issues and wall tiles, and add the paged `searchWallLinkSystems` read.

Not breaking relative to 0.x (new in 1.0): `createTriageRouter` and `readWallLinkSnapshot` take new required options (`probes`, `resolveCreatorView`); `TriageSystemDirectory` gains the optional `searchSystemNames` and `onSystemDeleted`.
