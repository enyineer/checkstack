---
"@checkstack/backend-api": major
"@checkstack/healthcheck-backend-api": major
"@checkstack/telemetry-backend-api": major
"@checkstack/outbound-proxy-backend-api": major
"@checkstack/secrets-backend-api": major
"@checkstack/auth-backend-api": major
"@checkstack/healthcheck-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/outbound-proxy-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/auth-backend": patch
---

Remove a contribution in one way, and infer config types everywhere

The platform removes what a plugin contributed when the plugin leaves, so a plugin has nothing to clean up. `authStrategyExtensionPoint` and `telemetrySourceExtensionPoint` now infer the config type from the definition, so `config` is typed inside its methods.

BREAKING CHANGES:

- `register` of an extension point returns nothing. The `dispose()` of health check strategies, collectors and templates, the function `deriveTap` returned, and `unregister` of public hosts, public paths and pinned artifacts are removed.
- `SecretBackend` has no `config`: nothing ever read it. A backend describes its settings in `connection`.
