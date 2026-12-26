---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
"@checkstack/backstage-frontend": minor
---

Backstage setup review fixes (phase P2c).

- `@checkstack/backstage-common`: imported systems get a DISPLAY name from the entity (`metadata.title`, else `metadata.name`); the dry-run plan carries it as `systemName` and the stable folded provenance key separately as `systemKey`. The import provider config gains `displayName` and `groupTeamMap`, with `backstageProviderName` deriving the picker name (configured name, else the catalog host). The team-sync plan names how each target team was chosen (`mappingSource`), and the apply result lists the `unresolvedMembers`. `listImportProviders` returns a `name`; `previewIdentityMapping` and `confirmIdentityMapping` take a `method` (`directory` or `same-idp`), and the known key lists (`BACKSTAGE_DIRECTORY_KEY_OPTIONS`, `BACKSTAGE_SAME_IDP_SUBJECT_KEYS`) back the pickers.
- `@checkstack/backstage-backend`: the provider picker gets a readable name, the team sync carries the admin group-to-team map into the plan and records an identity audit entry (`team-sync-applied`) with the acting admin on every apply, and the identity mapping runs and confirms both the directory-key and the same-IdP methods (the latter labelled "matched by the same sign-in provider").
- `@checkstack/backstage-frontend`: the setup page follows the v6 mockup. The provider picker shows the name with the URL as secondary text. The import plan shows the display name with the stable key below it. The team sync explains the unresolved members inline. The identity section has the Connect button / Same SSO / Directory key method cards, labelled key pickers, tone-by-value count chips (zero is neutral) and one inline status line per section instead of stacking toasts. It now depends on `@checkstack/auth-common` for the sign-in provider list.
