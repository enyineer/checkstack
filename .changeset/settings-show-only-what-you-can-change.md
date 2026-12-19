---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
"@checkstack/cache-common": minor
"@checkstack/command-backend": minor
"@checkstack/command-common": minor
"@checkstack/command-frontend": minor
"@checkstack/common": minor
"@checkstack/frontend": minor
"@checkstack/frontend-api": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-frontend": minor
"@checkstack/integration-common": minor
"@checkstack/integration-frontend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/pluginmanager-frontend": minor
"@checkstack/queue-common": minor
"@checkstack/queue-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-frontend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/secrets-common": minor
"@checkstack/secrets-frontend": minor
"@checkstack/settings-frontend": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/ui": minor
---

Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

- `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
- `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
- `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
- `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
- Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
- `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
- `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.
