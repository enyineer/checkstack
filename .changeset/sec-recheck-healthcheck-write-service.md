---
"@checkstack/healthcheck-backend": patch
---

GitOps and the health-check automation actions now write through the same fully wired service as the API (`createHealthCheckWriteService`: settings, catalog client and config secrets are required). GitOps-made assignments previously ignored the platform notification defaults and pushed satellite assignments without system names or environments.
