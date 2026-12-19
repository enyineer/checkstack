---
"@checkstack/satellite-common": minor
---

Satellites can report per-strategy readiness without advertising a capability. `authenticate` and `heartbeat` carry an optional `strategyReadiness` map (qualified strategy id to `{ ready: true }` or `{ ready: false, reason }`, with the strategy's display `label`), `SatelliteSchema` exposes it as `strategyReadiness`, and a service-only `getSatelliteStrategyReadiness` RPC reads it for other plugins. An agent that omits the field is "unknown", never "ready".
