# @checkstack/k8s-events-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/telemetry-backend-api@1.0.1
  - @checkstack/telemetry-common@1.0.1
  - @checkstack/k8s-events-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

- fe5dedc: Extract the telemetry contract into `@checkstack/telemetry-backend-api` and close the contract-shape findings (TL1-TL6, X4, X7).

  BREAKING CHANGES:

  - Extension points (`telemetrySourceExtensionPoint`, `telemetrySinkExtensionPoint`, `telemetryDeriveTapExtensionPoint`), `defineTelemetrySourceType`, the definition and context types, `telemetryPushTokenInvalidatedHook`, `telemetryPushTokenVerifierRef`, `telemetrySourceLifecycleRef`, `createStreamBindAuthorizer` and `createEnvironmentValidator` move from `@checkstack/telemetry-backend` to `@checkstack/telemetry-backend-api`. `@checkstack/telemetry-backend` no longer exports anything but the plugin. Update imports; no compatibility re-exports remain. The internal `telemetry.source.reconcile-requested` hook stays unexported.
  - `TelemetrySourceTypeDefinition.description` is `Text` (was `string`), and `push.endpoints[].label` is `Text`. The wire descriptor still carries resolved strings.
  - A sink's `streamResourceType` must be qualified by the contributing plugin (`logstream.stream`); registration throws otherwise.
  - `telemetryDeriveTapExtensionPoint.register` returns a disconnect function; taps of an uninstalled plugin go quiet.
  - `pull.execute` may return `{ summary }`; `TelemetrySinkWriteResult` gains optional `retryable` and `reason`.
  - New `webhook.verify({ request, secret, rawBody })` escape hatch beside the declarative `webhook.signature` (declaring both is rejected at registration).

  Persisted data is unchanged: source type ids were already stored as `<pluginId>.<id>` and instance configs keep their version; no migration.

### Minor Changes

- fe5dedc: Signals and sources: source types have distinct, plain names and descriptions without markdown, source types are grouped by signal, the traces table no longer overlaps on phones, rates fall to zero when a stream goes quiet, empty Signals pages point to adding a source, and log pattern placeholders read as "changes from line to line".

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Kubernetes event sources keep the newest events when there are more than the maximum per pull, and log a warning that some are missing. They used to stop at the maximum without a warning, which always left out the namespaces that come last in the alphabet.

  `@checkstack/k8s-events-common` exports `K8S_EVENTS_TRUNCATED_MESSAGE`.

- fe5dedc: Dead-code cleanup with no public API change: drop package dependencies the package never imports (for example unused `zod`, `hono`, `@orpc/*`, `@checkstack/queue-api` and cross-plugin backend entries), remove internal helpers and type aliases with no caller, and wire previously duplicated literals to their named constants.
- fe5dedc: Answers of other servers are limited in size: 32 MiB by default in every shared
  client, with a larger limit for a Backstage catalog and package metadata. New
  `boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
- fe5dedc: Migrated to the unified `ConfigService` object signature, the `secret()` marker and the `{ id, label, config }` registry definition shape. Stored configs, secrets and registry ids are unchanged.
- fe5dedc: Migrate to the one-phase init, scoped extension-point handles and `implementContract`. Registered ids are unchanged.
- fe5dedc: Register on the unified registry shape (`label`, `config: Versioned`, one `register` verb) and fix config schemas that the registration-time bounds audit caught (missing descriptions and bounds). Registered ids and stored configs are unchanged.
- fe5dedc: Plugin tooling and API-stability guards for 1.0.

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

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [bbd7a96]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/telemetry-common@1.0.0
  - @checkstack/telemetry-backend-api@1.0.0
  - @checkstack/k8s-events-common@1.0.0

## 0.1.13

### Patch Changes

- Updated dependencies [8b8bc53]
  - @checkstack/backend-api@0.38.0
  - @checkstack/telemetry-backend@0.2.11

## 0.1.12

### Patch Changes

- @checkstack/telemetry-backend@0.2.10

## 0.1.11

### Patch Changes

- @checkstack/backend-api@0.37.1
- @checkstack/telemetry-backend@0.2.9
- @checkstack/telemetry-common@0.3.1
- @checkstack/k8s-events-common@0.1.6

## 0.1.10

### Patch Changes

- @checkstack/telemetry-backend@0.2.8

## 0.1.9

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [4a4dce4]
  - @checkstack/common@0.25.0
  - @checkstack/backend-api@0.37.0
  - @checkstack/telemetry-common@0.3.0
  - @checkstack/telemetry-backend@0.2.7
  - @checkstack/k8s-events-common@0.1.5

## 0.1.8

### Patch Changes

- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
  - @checkstack/backend-api@0.36.0
  - @checkstack/common@0.24.1
  - @checkstack/telemetry-backend@0.2.6
  - @checkstack/telemetry-common@0.2.2
  - @checkstack/k8s-events-common@0.1.4

## 0.1.7

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/backend-api@0.35.4
  - @checkstack/telemetry-backend@0.2.5

## 0.1.6

### Patch Changes

- Updated dependencies [b8a00da]
- Updated dependencies [b8a00da]
  - @checkstack/backend-api@0.35.3
  - @checkstack/telemetry-backend@0.2.4

## 0.1.5

### Patch Changes

- Updated dependencies [68ef4b2]
  - @checkstack/backend-api@0.35.2
  - @checkstack/telemetry-backend@0.2.3

## 0.1.4

### Patch Changes

- @checkstack/telemetry-backend@0.2.2

## 0.1.3

### Patch Changes

- @checkstack/telemetry-common@0.2.1
- @checkstack/backend-api@0.35.1
- @checkstack/k8s-events-common@0.1.3
- @checkstack/telemetry-backend@0.2.1

## 0.1.2

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [1deaac5]
  - @checkstack/common@0.24.0
  - @checkstack/backend-api@0.35.0
  - @checkstack/telemetry-common@0.2.0
  - @checkstack/telemetry-backend@0.2.0
  - @checkstack/k8s-events-common@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies [be74b01]
  - @checkstack/k8s-events-common@0.1.1
  - @checkstack/telemetry-backend@0.1.1
  - @checkstack/backend-api@0.34.1
  - @checkstack/telemetry-common@0.1.1

## 0.1.0

### Minor Changes

- 6c8b36b: New Kubernetes events source (`k8s-events.k8s-events`): an interval-pull
  source that lists cluster events from the modern `events.k8s.io/v1` API
  (request shapes verified against the official Kubernetes API reference)
  and ingests them as log records - Warning events as warnings, with the
  event's reason/note as the body and the regarding-object identity,
  reporting controller, and a stable `k8s.event.uid` in the attributes.
  Auth is a service-account bearer token (encrypted at rest, resolved
  just-in-time on satellites); namespace, fieldSelector and labelSelector
  scope the pull. Time-window pulls overlap slightly by design
  (`lookbackSeconds`), so rare duplicates are possible and documented -
  the stable event identity enables future dedupe. Supports satellite
  execution via a statically-linked pull executor.

  `maxEventsPerPull` caps EMITTED in-window records (the list API returns
  events roughly oldest-first, so the scan pages past out-of-window
  backlog to reach recent events); the scan itself is bounded by a
  40-page budget, and a busy cluster that exhausts it yields a partial
  window with an operator warning (core and satellite) recommending a
  namespace or fieldSelector, while a server that pages forever without
  items fails as a transport error.

### Patch Changes

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/telemetry-common@0.1.0
  - @checkstack/telemetry-backend@0.1.0
  - @checkstack/backend-api@0.34.0
  - @checkstack/k8s-events-common@0.1.0
  - @checkstack/common@0.23.0
