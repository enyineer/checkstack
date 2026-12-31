---
"@checkstack/healthcheck-snmp-backend": minor
---

The SNMP check gains three items: multiple OIDs in one request, a capped subtree walk, and an interfaces preset (IF-MIB status, in/out traffic and errors, with bit/s and errors/s computed within one run). The transport request is now a union keyed by `operation`.
