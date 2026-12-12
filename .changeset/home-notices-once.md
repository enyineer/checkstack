---
"@checkstack/dashboard-frontend": patch
"@checkstack/dashboards-backend": patch
---

Home no longer shows the guest sign-in card (or the queue-lag alert) twice. The top of Home owns those notices; the "Welcome" dashboard widget now holds only the welcome tip.
