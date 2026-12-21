---
"@checkstack/pluginmanager-common": minor
"@checkstack/backend": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/automation-frontend": minor
"@checkstack/auth-frontend": minor
"@checkstack/notification-frontend": minor
"@checkstack/test-utils-frontend": minor
"@checkstack/scripts": minor
"@checkstack/automation-backend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/secrets-frontend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/cache-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/problems-frontend": minor
"@checkstack/frontend": minor
---

Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.
