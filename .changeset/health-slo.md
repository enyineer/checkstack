---
"@checkstack/slo-backend": patch
---

- A daily SLO job that runs again stores no second value for the day and counts the day once in the streak. Extra values stored before are removed during the upgrade.
- The team sharing and access check pickers name SLOs by system, target and check, and find them by system name.
- The weekly SLO digest event carries system names.
