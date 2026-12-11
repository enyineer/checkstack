---
"@checkstack/healthcheck-backend": minor
---

Upgrade notes (not a breaking change to any package API):
- Health-check issues are now contributed to triage as one issue per failing check and environment (dedupe key `configurationId:environmentId`, probe locations collapsed into the detail) instead of one system-level signal through ai-backend's `systemSignalsExtensionPoint`. System status and configuration changes notify triage so its shared issue cache is evicted immediately.

State and scale: the source reads the existing durable health-status data; no new state.
