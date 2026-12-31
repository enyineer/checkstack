---
"@checkstack/ai-backend": major
"@checkstack/auth-backend": major
"@checkstack/automation-backend": major
"@checkstack/backend-api": major
"@checkstack/command-backend": major
"@checkstack/dashboards-backend": major
"@checkstack/gitops-backend": major
"@checkstack/integration-backend": major
"@checkstack/notification-backend": major
"@checkstack/satellite-backend": major
"@checkstack/script-packages-backend": major
"@checkstack/secrets-backend": major
"@checkstack/status-page-backend": major
"@checkstack/telemetry-backend": major
"@checkstack/tips-backend": major
"@checkstack/triage-backend": major
"@checkstack/usage-reporting-backend": major
---

One init phase and scoped extension-point handles for backend plugins.

BREAKING CHANGES:
- `env.getExtensionPoint(ref)` returns a handle bound to the calling plugin and may only be used from `init` (or later); calling it in `register()` throws. Calls made before the owner registers are buffered and replayed in order.
- Extension-point registrations take ONE argument. The trailing `pluginMetadata` parameter is removed from every `register*`, `add*`, `contribute` and `registerKind*` method; the owner receives the contributing plugin from its factory.
- `env.registerExtensionPoint(ref, ({ plugin }) => handle)` registers a per-contributor factory.
- `init` may return a value that `afterPluginsReady` receives as `initResult`. Replace module-level holders with it.
- `registerSearchProvider` from `@checkstack/command-backend` is now `searchProviderExtensionPoint`.
- Subscription specs are declared once in `init` via `notificationSubscriptionExtensionPoint.registerSubscriptionSpec(spec)`. `env.registerSubscriptionSpecs` and the RPC `registerSubscriptionSpec` call are removed.
- `rpc.implement` / `implementContract(contract)` returns the oRPC builder with correlation and auth middleware applied; `autoAuthMiddleware` and `correlationMiddleware` are no longer exported.
