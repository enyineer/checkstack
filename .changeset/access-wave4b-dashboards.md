---
"@checkstack/dashboards-backend": minor
"@checkstack/dashboards-frontend": patch
---

System dashboards follow a team role on their system (configuration edge). A dashboard of a private system is hidden from callers without a team role, the per-plugin system filter is replaced by the platform decision (global system read is no longer required on top of the dashboard permissions), and the owning team is optional when creating a system dashboard.
