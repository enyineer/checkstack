---
"@checkstack/backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/automation-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/telemetry-backend": patch
---

Team channels now receive notifications about automations, telemetry sources, the queue, GitOps providers and script packages. Each of these targets registers a read-access resolver: automations and telemetry sources are team-scoped (the global read rule, a grant, or the team's own grant), the others are rule-gated (the read rule for people, a vouching manager for teams). Before, team channels failed closed on them and never got those notifications.

The notification resource access extension point, `principalKey` and the generic `createRuleGatedAccessResolver` / new `createResourceGatedAccessResolver` now live in `@checkstack/backend-api` (re-exported from notification-backend), so plugins below notification-backend can register without a dependency cycle.
