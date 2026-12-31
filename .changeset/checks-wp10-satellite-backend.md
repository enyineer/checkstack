---
"@checkstack/satellite-backend": minor
---

Persist the per-strategy readiness a satellite reports on connect and heartbeat in a new `satellites.strategy_readiness` column (Postgres, so every pod reads the same answer; a heartbeat that repeats the report writes nothing). It is served on `listSatellites` / `getSatellite` and through the service-only `getSatelliteStrategyReadiness`. Includes a migration that adds the column with an empty default.
