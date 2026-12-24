---
"@checkstack/backstage-common": major
"@checkstack/backstage-backend": major
"@checkstack/backstage-frontend": minor
---

The Backstage setup page works on one provider that you choose once, and says what it will do.

- Team sync applies exactly the plan you previewed. When the catalog or the teams changed since, nothing is applied and you preview again.
- Identity matching shows people by account name, and the matches belong to the method you chose.
- The import preview lists only systems that really change, and counts the rest as up to date.
- The provider form lets you choose teams by name, one line per Backstage group.
- The links are a list like every other list, and all of it fits a phone.

BREAKING CHANGES:

- `backstage.previewTeamSync` returns a `previewId`, and `backstage.applyTeamSync` requires it. Pass the id of the preview the person saw.
- `backstage.previewTeamSync` and `backstage.applyTeamSync` return `orphanTeams` with names instead of `orphanTeamIds`.
- `backstage.confirmIdentityMapping` requires `backstageKey` and `checkstackProvider`. Pass the matching method the preview used.
- `backstage.previewIdentityMapping` returns `ambiguous[].accounts` with names instead of `ambiguous[].userIds`.
- `backstage.previewImport` counts unchanged systems in `unchangedCount` instead of listing them under `update`, and names systems instead of giving only their keys.
