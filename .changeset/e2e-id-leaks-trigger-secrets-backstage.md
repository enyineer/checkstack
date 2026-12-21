---
"@checkstack/automation-frontend": patch
"@checkstack/secrets-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/test-utils-frontend": patch
---

Plugin-defined ids no longer show as labels. The automation list no longer carries the trigger's event id (`automation.interval`) as a tooltip, and a trigger's collapsed card no longer prints it in its summary (the title already shows the trigger's display name). The secrets backend connection test names the backend by its label instead of its id. The Backstage "Client ID" help text no longer quotes the app-config path. The API reference is marked as an identifier area, since procedure names are its content.

The E2E id-leak guard no longer reads a domain-qualified key such as `backstage.io/oidc-sub` as a plugin id, and `seedOncePerWorker` (with a repo guard) stops a spec's `beforeAll` seeding twice in one worker.
