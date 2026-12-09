---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/catalog-frontend": patch
---

The Teams list has a sortable Systems column: `auth.getTeams` returns an additive `systemCount` (systems the team looks after), computed for the whole list in one grouped query. The user access sheet says "Not in any team" (and "No roles") instead of an empty heading. The system header, rail, preview drawer and Systems table now say "Looked after by Test (Editor)" with the team's real role and use "Owned by" only for a team that holds the Owner role (`ownershipPhrase`); the owner badge on groups, environments and secrets follows the same wording.
