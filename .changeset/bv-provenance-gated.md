---
"@checkstack/gitops-frontend": patch
---

The GitOps lock lookups behind the system, health-check, dependency and automation editors are gated on the caller's access: a team-only user (team grants, no role) no longer gets a 403 from `getProvenance` / `listSyncedProvenance` on every system page.
