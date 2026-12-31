---
"@checkstack/backstage-backend": patch
"@checkstack/backstage-common": patch
"@checkstack/backstage-frontend": patch
---

Backstage team sync: a catalog sync no longer creates or changes teams; teams are created only by the explicit Apply sync. Applying is idempotent and serialized per provider across pods (advisory lock), a group is bound to one team (unique provider + group ref, with a migration that keeps the oldest binding of any existing duplicates), and an existing team with the same name is adopted instead of duplicated. Existing duplicate teams stay (their data is untouched) and can be deleted in Teams.
