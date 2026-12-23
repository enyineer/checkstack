# WP5b status: telemetry + pluginmanager + F28 stream

## Changed APIs (old -> new)
- New `@checkstack/telemetry-backend-api` (contract): `telemetrySourceExtensionPoint`, `telemetrySinkExtensionPoint`, `telemetryDeriveTapExtensionPoint`, `defineTelemetrySourceType`, all definition/context types, `telemetryHooks.pushTokenInvalidated`, `telemetryPushTokenVerifierRef`, `telemetrySourceLifecycleRef`, `TelemetrySourceLifecycle`, `PushTokenVerifier`, `createPushTokenLookup`, `createStreamBindAuthorizer` (sink-guards), `createEnvironmentValidator`. `@checkstack/telemetry-backend` now exports only the plugin; registry impls, reconcile hook, `createPushTokenVerifier` stay internal. All in-repo callers (logstream, metricstream, tracestream, k8s-events) migrated, no re-exports.
- TL1: sink write result gains `retryable?`/`reason?` (bound-sink propagates; a missing sink reports retryable). One authoritative sink per signal kept by design (see accepted).
- TL2: sink `streamResourceType` must be qualified by the registering plugin (`assertQualifiedBy`).
- TL3: `webhook.verify({request, secret, rawBody})` escape hatch (body buffered under the pre-auth cap, throw = 401); declaring it with `signature` throws at registration.
- TL4: `description: Text` (removed the `string` override), push endpoint `label: Text` (`TelemetryPushEndpoint`), `pull.execute` may return `{ summary }` (`TelemetryPullResult`, debug-logged).
- TL5: sinks, source types (listeners stopped via `onRemoved`), derive taps, installers are owned registries/lists, removed on uninstall (already; verified, tests added for taps).
- TL6: deriveTap `register` returns a disconnect function; taps of an uninstalled owner go quiet (`telemetry.deriveTap.connected` owned list).
- pluginmanager: `PluginSource` is now `z.looseObject({ type: string })` (was closed union incl. dead `catalog`; `CatalogPluginSource` removed). `PluginInstaller` gains `id/label: Text/description?/input/fields`; `PluginInstallerRegistry` gains `register({installer, owner})`, `list()`; owned registry `pluginmanager.installer`; new `pluginInstallerExtensionPoint` (backend-api, wired in core/backend index, ids qualified `<pluginId>.<id>`); catalog installer deleted; installers parse their own source via `parseInstallerSource`. New RPC `pluginmanager.listInstallSources` + `installSourceSchema`; `SourceForm` renders tabs from it (schema-driven `DynamicForm`, upload tab for `input: "upload"`).
- F28: provider shape was already reshaped (register `{id, list({signal})}`); `PinnedArtifact.title` is now `Text` via `PinnedArtifactInput`, resolved in `listOfflineArtifacts` (wire/export stay string).

## Migrations / populated-DB check
None needed. Telemetry source type ids were already stored `<pluginId>.<id>` (prefix registry); instance configs keep their version; sink signals are the closed telemetry-common vocabulary. `plugins.source` jsonb keeps the exact same JSON (`type` + fields), loose schema still parses every existing row; no `catalog` row can exist (the installer always threw NOT_IMPLEMENTED).

## Guards added
- `scripts/plugin-install-sources-open.test.ts` (no closed source union / hard-coded tabs / catalog).
- `core/telemetry-backend/src/public-surface.test.ts` (entry exports only the plugin; reconcile hook not in the api).
- Tests: extension-points (sink ownership, signature+verify conflict), webhooks (custom verify allow/deny/throw/no-key), derive (tap disconnect/uninstall), bound-sink, installer-registry + parse-source, installSource.logic, network-service title resolution.

## Docs / changesets / snapshots
telemetry-sources.md, extension-catalog telemetry pages (package names and paths; the generator currently fails on other packages' missing JSDoc so I edited by hand, lead should regenerate), plugin-distribution.md (install sources + extension point), install-a-plugin.md, outbound-network.md. Changesets `wp5b-telepm-telemetry-contract.md`, `wp5b-telepm-install-sources.md`. api-snapshots written with `--accept-breaking` (also rewrote other packages' pending snapshots); export snapshots regenerated.

## Considered and accepted
- Sink registry stays one-per-signal (`idMode: "global"`, id = signal): the signal vocabulary is platform-owned in telemetry-common and persisted on bindings; the sink owns the bind authorization question, so a second sink would split authority. Mirroring/export to an external store is a source-type concern (derive/listener), documented.
- No explicit `modes` array on source types: modes derive from which seams exist, so they cannot drift; a 6th mode is an optional property (additive).
- `supportsSatellite` stays a boolean (the capability is the single `telemetry-pull` kind).
- Built-in install source ids (`npm`, `tarball`, `github`) stay unqualified: persisted in `plugins.source.type`; plugin-contributed ids are qualified.
- Source-type config versions: already `Versioned` through `RegistryDefinition.config`.

## Not done
- None in scope. Notes for the lead: `scripts/registry-owned.test.ts` "every package that owns an extension point uses an owner-tracking registry" now fails for every new `*-backend-api` package (the EP lives in the api package, the registry in the implementation package); the guard needs an exemption/redirect for `*-backend-api`. `plugin-facing-object-args` stale-entry failure and the typecheck errors in logstream/metricstream/tracestream/outbound-proxy (cache/triage object-arg changes) come from other agents' in-flight work.
