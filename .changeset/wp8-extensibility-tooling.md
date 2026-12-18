---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/frontend-api": major
"@checkstack/frontend": patch
"@checkstack/pluginmanager-common": minor
"@checkstack/dev-server": patch
"@checkstack/scripts": minor
"@checkstack/test-utils-backend": minor
"@checkstack/ai-backend-api": major
"@checkstack/ai-backend": patch
"@checkstack/telemetry-backend-api": major
"@checkstack/telemetry-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/k8s-events-backend": patch
"@checkstack/satellite-backend-api": minor
"@checkstack/satellite-backend": major
"@checkstack/healthcheck-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/status-page-backend": patch
---

Plugin tooling and API-stability guards for 1.0.

- A declaration-level API report of the plugin-facing packages (`bun run generate:api-report`, `api-report/*.api.md`): the shape of every export of `frontend-api`, `backend-api`, `common`, `ui` and every `*-common` and `*-backend-api`, with `generate:api-report:check` in CI and an advisory base compare (`check:api-report`, enforced with `--enforce` once 1.0 is tagged).
- `checkstack.apiVersion` (`PLUGIN_API_VERSION`, 1): the plugin API generation a plugin was built against. The installer and the boot-time compatibility pass refuse a plugin that needs a newer one; `doctor` flags a missing or malformed value and unknown fields of the `checkstack` block.
- `checkstack.type` has one vocabulary, `CHECKSTACK_PACKAGE_TYPES`, including `tooling` (never installable; the install schema says so).
- `doctor` flags a `zod` range that cannot overlap the host's (`HOST_SHARED_DEPENDENCIES`) and a frontend whose derived Module Federation remote name collides with another package's; the installer refuses the collision (`remote-name-collision`).
- New `@checkstack/satellite-backend-api` holds the satellite capability and check-bridge contracts (`satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint` and their types), moved out of `@checkstack/satellite-backend`.
- Every extension point declares a description and `since`.
- The health-check automation actions `enable_assignment` and `disable_assignment` announce `core.resource.updated` in the write's transaction.
- `@checkstack/test-utils-backend` gains `createHookOutboxTable`, `createOutboxEmitHook` and `readHookOutbox` to prove write and outbox event commit or roll back together; IT coverage for the voice call flows and the automation writes.
- `check:migrations` has a `migrate:dry-run` mode that also validates uncommitted migration files.

BREAKING CHANGES:

- `@checkstack/satellite-backend` no longer exports `satelliteCapabilityExtensionPoint`, `satelliteCheckBridgeExtensionPoint`, `SatelliteCapabilityHandler`, `SatelliteCapabilityRegistry`, `AdvertisedCapability`, `SatelliteCheckBridge`, `SatelliteCheckBridgeRegistry` or `SatelliteConfigSecrets`; import them from `@checkstack/satellite-backend-api`.
- `mfRemoteName` moved from `@checkstack/frontend-api` to `@checkstack/common` (the derivation is unchanged).
- `new ToolValidationError({ message, issues })` takes one object (was `(message, issues)`).
- `BoundTelemetrySink.emit({ signal, records })` takes one object (was `(signal, records)`).
