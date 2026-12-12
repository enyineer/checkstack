---
"@checkstack/slo-backend": patch
---

The SLO budget embed widgets return an empty payload when the linked systems define no objective, so Backstage shows "No SLO" instead of a misleading 100% error budget.
