---
"@checkstack/common": major
"@checkstack/command-common": major
"@checkstack/command-backend-api": major
"@checkstack/test-utils-frontend": major
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/command-backend": minor
"@checkstack/signal-common": major
"@checkstack/signal-backend": minor
"@checkstack/api-docs-common": minor
"@checkstack/backend": patch
"@checkstack/backend-api": patch
"@checkstack/frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/ai-backend": patch
"@checkstack/ai-frontend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/logstream-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/tracestream-common": patch
"@checkstack/telemetry-common": patch
"@checkstack/secrets-common": patch
"@checkstack/maintenance-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/voice-common": patch
"@checkstack/test-utils-backend": patch
---

Team members see the pages and commands their team role allows.

- A page, menu entry or settings section now opens for every team role that may use it: a Viewer sees pages that only read, a Responder pages that operate. Before, only Editors and Owners did, although the server already allowed the calls.
- Someone who may edit one object is no longer offered to create new ones when their team may not; the server refused that already.
- The command palette offers a command when its page opens for you, also through a team. Before, it looked at global access only.
- When the access service does not answer, a check for "any team access" fails instead of passing.
- The "You can call" filter of the API reference no longer lists create calls for a team that may only edit.

For plugin authors: `signalService.sendToAuthorizedUsers` takes `resourceId`. With it the signal goes to exactly the people who may read that object, team roles and private objects included.

BREAKING CHANGES:
- `CommandDefinition` and search results take `gate` (a `Gate`, usually the one of the page the command opens) instead of `requiredAccessRules` and `manageCapability`. `filterByAccessRules` is removed, and a result no longer tells the browser which rules it needs.
- `GatePrincipal.manageableTypes` is replaced by `teamGrants` (`{ read, operate, manage, create }`), built with `teamGrantTypes(...)`. `auth.myTeamGrantTypes` returns the caller's.
- A `{ procedure }` gate on a `create` procedure passes only for a creator grant, the declared parent or a declared sibling type. Give a page that also edits `{ any: [{ procedure: create }, { procedure: update }] }`.
- `sendToAuthorizedUsers` no longer takes `pluginMetadata`.
- `teamPersona({ roles })` in the frontend test kit sets the role a team holds.
