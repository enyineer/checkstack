---
"@checkstack/integration-backend-api": major
"@checkstack/script-packages-backend-api": major
"@checkstack/integration-backend": major
"@checkstack/script-packages-backend": major
"@checkstack/secrets-backend": major
"@checkstack/automation-backend": major
"@checkstack/backend-api": minor
"@checkstack/satellite": minor
"@checkstack/integration-common": patch
"@checkstack/ai-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/scripts": patch
"@checkstack/healthcheck-script-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/oncall-goalert-backend": patch
---

Give the integration and script-package contracts their own packages, so a plugin never depends on another plugin's runtime

`@checkstack/integration-backend-api` holds what an integration provider or an action with a stored connection needs. `@checkstack/script-packages-backend-api` holds `scriptPackageRootRef`, the service that tells a script runner where the installed npm packages are, on a core instance and on a satellite. A plugin loaded by a satellite can now depend on that service; a dependency the satellite does not have fails the load with the service's name instead of handing `undefined` to `init`.

BREAKING CHANGES:

- `integrationProviderExtensionPoint`, `connectionStoreRef`, `ConnectionStore`, `IntegrationProvider`, `ConnectionOption`, `GetConnectionOptionsParams`, `ProviderDocumentation`, `TypedProviderConnection`, `parseConnectionConfig` and `ConnectionConfigInvalidError` moved from `@checkstack/integration-backend` to `@checkstack/integration-backend-api`.
- `TestConnectionResult` is removed: use `ConnectionTestOutcome` from `@checkstack/common`.
- `defineIntegrationProvider` and the `Erased*` / `Registered*` provider types are no longer exported. Pass the provider to `integrationProviderExtensionPoint.register(...)`.
- `ResolutionRootStatus` is now `ScriptPackageRoot` in `@checkstack/script-packages-backend-api`. A plugin asks `scriptPackageRootRef` instead of calling `resolveResolutionRoot*`.
- `EMPTY_MASKING_CONTEXT` and `SecretMaskingContext` are exported by `@checkstack/backend-api` only.
- The unused `automationRegistriesRef` and `automationArtifactStoreRef` services are removed.
