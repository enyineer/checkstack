---
"@checkstack/maintenance-common": patch
"@checkstack/maintenance-backend": patch
---

A maintenance that was closed early counts as maintenance only until it was closed, so an SLO that leaves out maintenance counts a later outage.
