---
"@checkstack/metricstream-backend": patch
---

Flush the buffered metric datapoints on a graceful backend shutdown with its own time budget (shutdown hook), not only when the plugin is removed. Only this pod's buffer is written.
