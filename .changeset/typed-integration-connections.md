---
"@checkstack/integration-backend": major
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/ai-backend": patch
---

Integration connection configs are typed from and parsed through the provider's own schema instead of being cast to hand-written types.

- New `connectionStore.getConnectionForProvider({ provider, connectionId })` returns a connection of that provider with its config parsed through the provider's versioned connection schema; the config type is inferred from `provider.config`. A connection of another provider reads as not found, and a stored config that no longer matches throws `ConnectionConfigInvalidError` (field paths only, never values).
- New `defineIntegrationProvider` erases a provider at the registry boundary. The extension point calls it for you: `testConnection` and `getConnectionOptions` now receive configs parsed through the provider's schema (an invalid submitted test config is reported as a failed test, not handed to the provider).
- Jira, Teams and Webex read their connections through the typed accessor (no `connection.config as ...` casts); the Jira dry run parses the redacted preview with a schema derived from the connection schema.

BREAKING CHANGES:
- `RegisteredIntegrationProvider` is no longer generic; it is the erased form (`ErasedIntegrationProvider` plus `qualifiedId` / `ownerPluginId`). Use `IntegrationProvider<TConnection>` for typed definitions.
- `GetConnectionOptionsParams` takes the connection type (`GetConnectionOptionsParams<TConnection>`, default `unknown`) and its `getConnectionWithCredentials` returns only a parsed connection of the same provider. Annotate the parameter with your connection type instead of casting `connection.config`.
- `IntegrationProviderRegistry.register` takes the erased provider returned by `defineIntegrationProvider`.
