---
"@checkstack/backend-api": major
"@checkstack/backend": minor
"@checkstack/signal-common": major
"@checkstack/signal-backend": minor
"@checkstack/signal-frontend": patch
"@checkstack/frontend-api": major
"@checkstack/frontend": minor
"@checkstack/auth-backend": major
"@checkstack/common": minor
"@checkstack/test-utils-backend": minor
"@checkstack/automation-backend": major
"@checkstack/automation-common": patch
---

Plugin authoring gets typed registration helpers.

New: `env.registerJob`, `env.registerWorker` (with a typed `enqueue`), `env.onUserDeleted`, `registerInit({ clients })` with `optional(...)`, `notFound` / `orThrow`, `meta.emits` with `emitsSignal`, and `createMockRpcClient` / `mockApi` / `mockClient` in `@checkstack/test-utils-backend`. Queue names, consumer groups, recurring-job keys, signal ids and hook ids are unchanged.

BREAKING CHANGES:
- `@checkstack/signal-common`: `createSignal` requires `scope` (`"plugin"` or `{ resourceKey }`). Add `scope: "plugin"` to keep today's behavior.
- `@checkstack/frontend-api`: the `signals:` registry on `createFrontendPlugin` is removed. Invalidation derives from the `resourceKey` in the signal envelope; delete the registry.
- `@checkstack/auth-backend`: `authHooks.userDeleted` is removed. Use `env.onUserDeleted(handler)`.
- `@checkstack/automation-backend`: `ActionDefinition.requiredAccessRules` takes access rule objects instead of qualified id strings, and `connectionProviderId` is typed `<pluginId>.<providerId>`.
