---
"@checkstack/dashboard-frontend": patch
---

System badge bulk queries (health, incidents, maintenance) fire only when the caller may read that source, so a role without a rule no longer issues guaranteed-403 calls.
