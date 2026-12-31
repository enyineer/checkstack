---
"@checkstack/backend-api": minor
"@checkstack/ai-backend": minor
"@checkstack/integration-common": minor
"@checkstack/integration-backend": minor
"@checkstack/notification-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-backend": minor
"@checkstack/notification-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

The AI dry run now validates the opaque plugin configs a contract carries. `integration.createConnection` / `updateConnection`, `notification.updateDeliveryStrategy`, `auth.updateStrategy` and `telemetry.createSource` / `updateSource` mark their config with `registryConfig`, and the owning backends contribute a validator through the new `configRegistryValidatorExtensionPoint` (`@checkstack/backend-api`). A drafted config is checked against the provider, strategy or source type schema before the confirm card, and every issue (unknown type, unknown field, wrong type, out-of-range value) comes back at once with its path and a fix. New exports: `integrationProviderRegistry`, `notificationStrategyRegistry`, `authStrategyRegistry`, `telemetrySourceTypeRegistry`.
