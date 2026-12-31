---
"@checkstack/satellite-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/anomaly-backend": patch
---

GitOps writes of satellites, system dependencies and anomaly settings use the same write path as the API. Deleting a satellite (either way) now removes its problems, emits `satellite.removed` so health checks drop the satellite, and broadcasts it offline; notification follow resources stay in sync. GitOps and automation dependency changes fire the dependency triggers and history, broadcast and release grants on delete. GitOps anomaly settings invalidate the anomaly and baseline caches.
