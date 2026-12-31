---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Roles hold capabilities. A role is a base preset (none, viewer, responder, editor) plus added and removed capabilities plus optional raw extra rules; its effective rules are computed from the in-code capability registry and cached on the shared auth cache. The Viewer, Responder, Editor and Admin presets are built in, read-only and computed live. New users, admin-created users and first-time external logins get Viewer (`DEFAULT_ROLE_ID`); the pre-1.0 `users` role is gone.

Migration `0017_access_model_capabilities` renames the merged access-rule ids in role grants and the disabled-default markers (`auth.users.create.manage` to `auth.users.manage`, `auth.roles.{create,update,delete}.manage` to `auth.roles.manage`, `ai.skill-create.manage` to `ai.skill.manage`, `triage.acknowledgement.manage` to `triage.issues.operate`, `dependency.map.read` to `dependency.dependency.read`, `secrets.secret.use.manage` to `secrets.secret-reference.operate`, `notification.notification.send.manage` to `notification.notification.operate`). A one-time boot conversion (advisory lock plus a durable marker) then expresses every role as capabilities plus leftover rules without changing what it grants, replaces an uncustomized `users` role by Viewer (a customized one is kept as the custom role "Users"), and converts the Anonymous role exactly.

New API (additive): `getCapabilities`, `previewRoleChange`, `createCustomRole`, `updateCustomRole`, `getReplacedRoles`; `getRoles` also returns `kind`, `basePreset`, `capabilities` and `extraRules`. `createRole` and `updateRole` are deprecated and keep working. New AI tool `auth.proposeRole` with "Designing roles" guidance. `@checkstack/auth-common` exports the role model (`resolveRoleCapabilities`, `validateRoleDraft`, `diffRoleAccess`, `holdsCapability`), the role id constants and `GUEST_ACCESS_PRESETS`. Role changes are checked against what the caller holds, a role you hold cannot be changed, and the last administrator cannot be demoted. The Roles page shows presets as built in and read-only.
