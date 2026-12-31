---
"@checkstack/healthcheck-backend": patch
---

Health reads stay fast with months of run history. The system overview, the
system situation, system status, the triage "failing since" lookup, the
schedule reconciler and state transition reads no longer scan the whole history
of a check, so health checks no longer drop out of `catalog.getSystemSituation`
on a busy instance.

The upgrade replaces one index on the run history and adds two, built online at
startup without blocking writes. No data changes.
