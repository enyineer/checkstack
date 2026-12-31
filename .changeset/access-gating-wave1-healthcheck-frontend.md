---
"@checkstack/healthcheck-frontend": patch
---

Health matrix and landing stat are gated on `healthcheck.status.read`; satellite lists in the history and assignment views are gated on `satellite.read`; the system checks card maintenance read is team-aware.
