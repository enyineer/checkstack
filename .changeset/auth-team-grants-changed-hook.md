---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/catalog-backend": minor
---

Emit a generic `auth.team-grants.changed` hook when a team's grants on objects change.

- auth-common: new `authGrantHooks.teamGrantsChanged` (`{ teamIds, objectType?, objectIds }`).
- auth-backend: `writeRelation`, `removeRelation`, `setOwner` and `deleteTeam` emit it after the write.
- catalog-backend: subscribes (work-queue mode) and reports a `teams` target membership change for system and group grants, so automation outcome triggers and conditions targeting teams re-evaluate.
