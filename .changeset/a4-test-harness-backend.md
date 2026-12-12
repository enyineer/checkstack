---
"@checkstack/test-utils-backend": minor
"@checkstack/backend-api": major
---

Add the plugin test harness to `@checkstack/test-utils-backend`: `createTestPlugin` runs a backend plugin's real `register()` and `init()` against fake core services and captures what it registered (routers, jobs, workers, settings, access rules, resources, extension-point contributions, emitted hooks). `callRouter` / `callRouterError` call a registered procedure through the real middleware chain as an admin, user, team-scoped user, service, application or anonymous principal. `createFakeAuth` and the recording proxy used by the registry scripts are exported too, and `scripts/lib/capture-registrations.ts` now builds on them.

`createMockRpcContext` moves here from `@checkstack/backend-api`.

BREAKING CHANGES:
- `@checkstack/backend-api/test-utils` is removed. Import `createMockRpcContext` from `@checkstack/test-utils-backend` and add it to your `devDependencies`.
