---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Teams own systems and attached things follow. The relation store evaluates four team roles (viewer, responder, editor, owner) and honours registered inheritance edges everywhere access is decided: `check`, `listAccessibleObjectIds`, `listObjectsForTeams` (new optional `inheritedAction`), `hasAnyTypeGrant`, `myAccessibleTypes`, `myManageableTypes`, `listMyAccessibleResources`, `canCreate` (new optional `parentAction`) and the anonymous private-id set. Everything is computed set-based on read from the shared database with no pod-local cache; the per-type private-id cache is invalidated when a contributor reports a link change or a system's privacy changes. A private system makes what is attached only to private systems private. Sharing (`writeRelation`, `removeRelation`, `setObjectPublic`) now needs the Owner role (or the global manage rule), and making a team owner demotes the previous owner to editor. Creating a child of an inheriting type no longer requires an owning team.

New API (additive): `explainAccess`, a read tool that explains why a user, application, guest, role or team can or cannot do something (capability, procedure or object action), with sources, blockers and the cheapest fix, plus the "Explaining and changing who can do what" AI guidance. `writeRelation` takes `responder`; relation outputs may return `responder`; `check`, `listAccessibleObjectIds`, `listMyAccessibleResources`, `hasAnyTypeGrant` and `myAccessibleTypes` accept `operate`. The Team access editors treat only Editor and Owner as able to manage.
