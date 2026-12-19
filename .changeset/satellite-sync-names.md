---
"@checkstack/script-packages-common": patch
"@checkstack/script-packages-backend": patch
"@checkstack/script-packages-frontend": patch
---

Settings > Script packages > "Satellite sync" now shows each satellite by name instead of its raw id. `listSatelliteSyncState` returns a `satelliteName` per row (resolved in one batched satellite lookup, `null` for a deleted satellite, shown as "Unknown satellite").
