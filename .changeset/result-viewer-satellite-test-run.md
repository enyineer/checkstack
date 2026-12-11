---
"@checkstack/satellite": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
---

Add one-off test runs on satellites. The protocol gains `test_run` (core to satellite: an assignment with resolved run secrets and a correlation id) and `test_result` (satellite to core: the raw result or an error). The satellite runs a test once and reports nothing as a run. `satellite-backend` routes a test to whichever pod holds the satellite's socket through the shared cache and a broadcast hook that carries ids only, accepts an answer only from the satellite it was sent to, and exposes it as `SatelliteCheckBridgeRegistry.runTest`.
