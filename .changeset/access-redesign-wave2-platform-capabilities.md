---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/ai-common": minor
"@checkstack/ai-backend": minor
"@checkstack/ai-frontend": patch
"@checkstack/common": minor
"@checkstack/queue-common": minor
"@checkstack/queue-backend": patch
"@checkstack/cache-common": minor
"@checkstack/cache-backend": patch
"@checkstack/pluginmanager-common": minor
"@checkstack/api-docs-common": minor
"@checkstack/usage-reporting-common": minor
"@checkstack/usage-reporting-backend": patch
"@checkstack/cache-memory-common": minor
"@checkstack/cache-redis-common": minor
"@checkstack/queue-bullmq-common": minor
"@checkstack/queue-memory-common": minor
---

Capabilities for the platform plugins (access redesign, wave 2).

- New capabilities for auth ("View users", "Invite and manage users", "View roles", "Manage roles", "View teams", "Manage teams", "Manage sign-in settings", "Manage applications and API keys"), AI ("Use the AI assistant", "Manage AI memory", "Manage AI skills", "Manage AI settings"), queue, cache, plugin manager, API docs and usage reporting. Backends register them with `env.registerCapabilities`.
- AI: using the assistant is a `view` capability, so every Viewer can chat; `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default (the assistant can only use tools the person's own access allows). Saving memories and managing skills are `edit`.
- OAuth scope bundle `checkstack:write` now also expands to every `*.operate` rule, and narrowing honours level implication, so a token for a principal holding only `manage` still carries the implied `operate` and `read` rules.
- Frontend: a `parentScope` bulk read keyed by parent id (`recordKey`) is gated on the own rule held globally or a team grant on a parent object (new `recordScoped` gate kind), so `useGatedQuery` no longer fires a call the server answers with FORBIDDEN. The new `auth.myAccessibleTypes` (`{ action?, objectGrantsOnly? }`) answers that gate; `auth.myManageableTypes` is unchanged.
- Users tab: assigning roles is gated on `auth.users.manage` (the rule `updateUserRoles` enforces), not `auth.roles.manage`.

BREAKING CHANGES:
- `auth.users.create.manage` is removed. Use `auth.users.manage` (also covers deleting users, assigning roles and sessions).
- `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed. Use `auth.roles.manage`, which now means "create, update and delete roles" (it previously described role assignment but guarded nothing). `authAccess.users.create` and `authAccess.roles.create/update/delete` are removed from `@checkstack/auth-common`.
- `ai.skill-create.manage` is removed. Use `ai.skill.manage` (create, edit and delete skills). `aiAccess.skillCreate` and the unused `aiAccess.mcpManage` are removed from `@checkstack/ai-common`.
- The unregistered, deprecated `cacheMemoryAccess`, `cacheRedisAccess`, `queueBullmqAccess` and `queueMemoryAccess` exports are removed; those packages now export only their plugin id.
