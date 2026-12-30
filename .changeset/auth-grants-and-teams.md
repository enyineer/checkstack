---
"@checkstack/auth-backend": patch
"@checkstack/auth-common": minor
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/backend-api": patch
---

Team grants and roles stay consistent. Two changes to one team's role at the
same time leave one role, an object keeps one owner, a grant for a team that
does not exist is refused, and `writeRelation`, `removeRelation` and
`setObjectPublic` no longer accept `*` as an object id. The deletion of a user
or a team reaches other plugins even if the instance stops right after: a team
deletion is announced by the new `authGrantHooks.teamDeleted` hook.
