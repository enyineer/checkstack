---
"@checkstack/maintenance-backend": patch
"@checkstack/anomaly-backend": patch
---

Fix: deleting a catalog system left it behind in other plugins. Maintenance windows kept the deleted system id as a target (the window now drops it, like an incident does, and a forward-only migration removes ids that already dangle), and anomaly detection kept the system's anomalies, baselines, per-assignment overrides and notification mutes (all removed now). A guard test lists every plugin that stores system ids and requires each to handle the deletion or say why it does not.
