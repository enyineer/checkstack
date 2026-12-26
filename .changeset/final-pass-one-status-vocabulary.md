---
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/ai-backend": patch
---

Home, embeds and the health check editor say a status in the same words as the rest of the app.

- The folded Reliability section on Home says "2 SLOs missed" for missed SLOs. It called them "at risk", next to rows and problems that said missed.
- Its maintenance count reads "2 maintenance windows", counts every window and not only the two it lists, and says when a window starts with the same rounding as the task list. One window read "in 1 h" and "in 2 h" on the same page.
- A failing check on Home reads "Down from Frankfurt (1 of 2 locations)", not "Unhealthy from ...".
- Embedded widgets show a check as Up or Down and a run as Passed or Failed.
- The summary of a health check draft, also in the assistant's confirm card, says "a run fails unless ..." and "Down at 5 failed runs", and "an LDAP directory check".
- The badge of a system in a running maintenance window says "Maintenance", as its status does.
- The documentation index follows the changed pages.
