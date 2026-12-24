---
"@checkstack/common": minor
"@checkstack/auth-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/voice-frontend": patch
"@checkstack/ui": patch
---

"No owning team" is now the one label for something no team owns, on every page. `@checkstack/common` exports it as `NO_TEAM_LABEL`, with `owningTeamSummary` for the closed "Owning team" section of an editor. The owner badge stays empty while the owner is still loading or could not be read, instead of claiming that there is none.
