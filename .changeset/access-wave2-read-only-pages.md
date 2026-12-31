---
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/integration-frontend": minor
"@checkstack/automation-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/gitops-frontend": patch
---

The Integrations and Script packages pages open read-only for holders of the read rule (nine script-packages getters relaxed from manage to read; no secret is returned, the registry token is exposed only as `hasAuthToken`). Write controls are gated with procedure-derived verdicts (`useGatedMutation` / `useProcedureAccess`). Automation "Run now", telemetry test and rotate buttons and gitops sync follow their new operate and credential rules.
