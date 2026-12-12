---
"@checkstack/healthcheck-frontend": patch
"@checkstack/anomaly-frontend": patch
---

Health check strategy and collector reads (the editor, charts, the run detail panel and anomaly field labels) and the platform notification defaults in the editor go through the gate derived from their contract. A caller without any health check grant no longer gets a 403, and the charts no longer stay loading for them; a team member with a health check grant gets them without a global rule.
