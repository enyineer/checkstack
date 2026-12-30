---
"@checkstack/anomaly-frontend": patch
---

- Saving an anomaly exception stores only the values that differ from the check, so the system keeps following the check for the rest.
- Changing the time range of the anomaly history starts at the first page.
