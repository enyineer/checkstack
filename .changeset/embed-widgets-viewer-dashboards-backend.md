---
"@checkstack/dashboards-backend": patch
---

Fix: the embed widget of this plugin read with the service client, so every viewer saw what only the service could read (for the saved-dashboards widget, every dashboard). It reads as the viewer now.
