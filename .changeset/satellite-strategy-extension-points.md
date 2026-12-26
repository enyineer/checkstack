---
"@checkstack/satellite": patch
---

The satellite agent loads its health-check strategies and collectors again. Strategy and collector plugins register through the `healthcheck.strategy` and `healthcheck.collector` extension points, which the satellite did not provide, so every plugin failed to load and the agent ran no checks.
