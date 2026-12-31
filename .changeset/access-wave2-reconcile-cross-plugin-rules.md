---
"@checkstack/backend-api": patch
"@checkstack/backend": patch
---

A contract procedure may reference another plugin's access rule (for example anomaly reading a health check configuration). The boot validator and the authorization middleware now qualify a rule by the plugin that owns it (`rule.pluginId`) instead of the contract's plugin, which fixed the "Contract validation failed" boot error for `anomaly.getAnomalyConfig`. Adds tests for the validator.
