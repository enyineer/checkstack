---
"@checkstack/frontend-api": major
"@checkstack/backend-api": major
"@checkstack/common": major
"@checkstack/catalog-backend-api": major
"@checkstack/telemetry-backend-api": major
"@checkstack/triage-backend-api": major
"@checkstack/satellite-backend-api": major
"@checkstack/automation-backend-api": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/tips-backend-api": major
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend-api": major
"@checkstack/command-common": major
"@checkstack/healthcheck-execution": patch
"@checkstack/catalog-backend": patch
"@checkstack/status-page-backend": patch
---

Settle the last names before 1.0

A health check strategy can bring its own group when none of the built-in ones fits: set `category` to an id of your plugin and give it a `categoryLabel`. The text of an entity trigger can be translated like every other text. The `pluginInstallerExtensionPoint` contract is complete: `FetchedTarball` and `InstalledArtifact` are exported next to it.

BREAKING CHANGES:

- `ReadScope` and `readScopeOf` of `@checkstack/frontend-api` are `ReadCoverage` and `coverageOf`. The `ReadScope` of `@checkstack/common` keeps its name. The unused `ChartMeta` of `@checkstack/backend-api` is removed.
- The automation health state, satellite check bridge and triage system directory extension points moved to the `/host` entry of their package. They are for the platform only.
- `triageIssuesExtensionPoint`, `triageTasksExtensionPoint` and their types are `triageIssueSourceExtensionPoint` and `triageTaskSourceExtensionPoint`. Extension point ids are singular and camelCase.
- `situationRelay` is `defineSituationRelay` and `systemHubChangeHook` is `defineSystemHubChangeHook`.
- `telemetryPushTokenInvalidatedHook` is `telemetryHooks.pushTokenInvalidated`. The hook id is the same.
- The slots for the app status and the user menu are `core.shell.app-status` and `core.shell.user-menu.items`, and dashboard widgets go into `core.dashboard.widget`. Import the slot constant and nothing changes for you.
- A search result of the command API no longer carries `requiredAccessRules` and `manageCapability`. Results were already filtered for the caller, and the server never filled either field.
