---
"@checkstack/healthcheck-dns-backend": patch
---

An NXDOMAIN or NODATA answer from the name server is now a completed lookup that exposes an empty `values` list and `recordCount` of 0, instead of failing the run as a transport error. Assert on the record count to decide whether a missing record is unhealthy. Timeouts, refused connections and other resolver failures still fail the run.
