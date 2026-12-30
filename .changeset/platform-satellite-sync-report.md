---
"@checkstack/script-packages-common": major
---

Only the platform can report a satellite's package sync state.

BREAKING CHANGES:
- `reportSatelliteSyncState` is a service procedure. A user or application can no longer call it; read the state with `listSatelliteSyncState`.
