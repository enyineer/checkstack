---
"@checkstack/telemetry-backend": major
"@checkstack/telemetry-backend-api": minor
"@checkstack/telemetry-common": minor
"@checkstack/logstream-backend": major
"@checkstack/metricstream-backend": major
"@checkstack/tracestream-backend": major
"@checkstack/k8s-events-backend": major
---

Extract the telemetry contract into `@checkstack/telemetry-backend-api` and close the contract-shape findings (TL1-TL6, X4, X7).

BREAKING CHANGES:

- Extension points (`telemetrySourceExtensionPoint`, `telemetrySinkExtensionPoint`, `telemetryDeriveTapExtensionPoint`), `defineTelemetrySourceType`, the definition and context types, `telemetryPushTokenInvalidatedHook`, `telemetryPushTokenVerifierRef`, `telemetrySourceLifecycleRef`, `createStreamBindAuthorizer` and `createEnvironmentValidator` move from `@checkstack/telemetry-backend` to `@checkstack/telemetry-backend-api`. `@checkstack/telemetry-backend` no longer exports anything but the plugin. Update imports; no compatibility re-exports remain. The internal `telemetry.source.reconcile-requested` hook stays unexported.
- `TelemetrySourceTypeDefinition.description` is `Text` (was `string`), and `push.endpoints[].label` is `Text`. The wire descriptor still carries resolved strings.
- A sink's `streamResourceType` must be qualified by the contributing plugin (`logstream.stream`); registration throws otherwise.
- `telemetryDeriveTapExtensionPoint.register` returns a disconnect function; taps of an uninstalled plugin go quiet.
- `pull.execute` may return `{ summary }`; `TelemetrySinkWriteResult` gains optional `retryable` and `reason`.
- New `webhook.verify({ request, secret, rawBody })` escape hatch beside the declarative `webhook.signature` (declaring both is rejected at registration).

Persisted data is unchanged: source type ids were already stored as `<pluginId>.<id>` and instance configs keep their version; no migration.
