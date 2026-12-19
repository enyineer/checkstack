---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
"@checkstack/backstage-frontend": minor
---

Backstage team sync, identity mapping and the admin setup page (phase P2b).

- `@checkstack/backstage-common`: the team-sync additions (`buildTeamGroups`, `normalizeMemberRef`, the existing team id and a summary on a plan entry), the identity-mapping dry-run schemas, and the procedures `listImportProviders`, `previewImport`, `previewTeamSync`, `applyTeamSync`, `previewIdentityMapping` and `confirmIdentityMapping`, plus the `backstageSetupSettingsPage` (Settings > Organization > Backstage setup).
- `@checkstack/backstage-backend`: the team sync is persisted (which teams the import manages and which members it added, two new tables) and applied by the import sync worker through the `gitops.sync.providerCompleted` hook; the identity mapping confirms a match as a `vouched` identity in the existing personal-identity store and writes to the existing identity audit log. The admin setup page wires all three dry runs.
- `@checkstack/backstage-frontend`: the Backstage setup page (import preview, team sync, identity matching), each a dry run with a confirm before it is applied.
