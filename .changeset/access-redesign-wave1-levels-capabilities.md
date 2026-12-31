---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
---

Rule levels and the capability API (access redesign, wave 1).

- `AccessLevel` is now `"read" | "operate" | "manage"`, ordered read < operate < manage. A new `isRuleGranted({ granted, rule })` is the single rule check: the wildcard `*`, the exact id, or a higher level of the same `<pluginId>.<resource>` (so `x.y.manage` satisfies `x.y.operate` and `x.y.read`). `isAccessRuleSatisfied` is now a thin wrapper over it.
- The RPC middleware (`autoAuthMiddleware`, bulk and list filters, team-scoped checks, the OpenAPI router and the plugin upload route) uses `isRuleGranted`, so a role holding only `manage` now passes a procedure that requires `read`; implication is enforced in the backend, not only the frontend. Team grants still only know `read` and `manage`; an `operate` rule maps to `manage` there (`teamActionForLevel`) until a team Responder role exists.
- New `defineCapabilities`, `resolveCapabilityClosure`, `rulesForCapabilities`, `validateCapabilityRegistry`, `presetForLevel` and `PRESET_ROLES` in `@checkstack/common`; plugins can register capabilities with `env.registerCapabilities(...)` and the loaded set is read with `env.pluginManager.getAllCapabilities()`.
- New `bun run check:capabilities` script (report-only until every plugin declares capabilities).
