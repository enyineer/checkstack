---
"@checkstack/problems-common": major
"@checkstack/problems-backend": major
"@checkstack/problems-backend-api": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-backend-api": minor
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/backend-api": minor
"@checkstack/incident-common": minor
"@checkstack/incident-backend": minor
"@checkstack/maintenance-backend": minor
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/telemetry-common": minor
"@checkstack/telemetry-backend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/tracestream-common": minor
"@checkstack/tracestream-backend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-backend": minor
"@checkstack/integration-webhook-common": minor
"@checkstack/integration-webhook-backend": minor
---

Problems contract frozen for 1.0: object arguments, versioned stored shapes, one verb per extension point and a durable system-deleted hook.

BREAKING CHANGES:
- New package `@checkstack/problems-backend-api` carries the contributor contract; `@checkstack/problems-backend` no longer exports `problemsExtensionPoint`, the handle and notify types or `deferProblemKind` (no re-export). Import them from `@checkstack/problems-backend-api`. `problems-backend` keeps only its `/testing` harness.
- `problemsExtensionPoint` (four verbs) is split into `problemKindExtensionPoint`, `problemLinkTypeExtensionPoint` and `problemMuteSourceExtensionPoint`, each with the single verb `register`: `register({ kind, notify })`, `register({ linkType, onProblemEvent })`, `register({ source })`.
- `provideSystemDeletions` and the registry seam behind it are removed. Problems subscribes to the new durable `catalogHooks.systemDeleted` hook.
- `defineProblemKind({ plugin, ... })` and `defineProblemLinkType({ plugin, ... })` take one object (the plugin metadata was positional). `key` and `evidence` are `Versioned` (wrap the old zod schema in `new Versioned({ version: 1, schema })`); `label`, `description` and the link type label and mute source `noun` are `Text`. New optional `dedupeKey(key)` override documented as stable for the life of a kind; the default stays the canonical JSON of the key, so stored dedupe keys are unchanged.
- `ProblemKindHandle.findActiveMany` returns a `Map` keyed by dedupe key instead of an index-aligned array, and the handle gains `dedupeKeyOf({ key })`.
- `deferProblemKind({ kind, notify, limits })` and `registerOn({ extensionPoint, logger })` take objects. The test harness: `createInMemoryProblems({ kind, notify, now?, defaultFollowerUserIds? })` and `createProblemsTestEnv(...).extensionPointsFor({ pluginId })` returning `{ kinds, linkTypes, muteSources }` (was `extensionPointFor`).
- `ProblemKind.key` / `.evidence` are `Versioned` objects: use `kind.key.schema` to parse a current-version value; `ErasedProblemKind` gains `keyVersion`, `evidenceVersion`, `readKey`, `readEvidence` and `migrateEvidence`.

Also: `catalogHooks.systemDeleted` (`catalog.system.deleted`) and `groupDeleted` (`catalog.group.deleted`) are emitted once per cluster from the entity tombstones; `catalogHooks.environmentDeleted` has the id `catalog.environment.deleted` (the old `catalog.environment.removed` queue is drained too through the new `Hook.legacyIds`); `Hook` gains `version`, `description` and `legacyIds`; `core.plugins.ready` and `core.accessRules.registered` payloads are real serializable schemas.

Stored data survives: a new migration adds `problems.key_version` and `problems.evidence_version` (default 1, matching every existing kind). A stored key or evidence of an older version is migrated when it is read (notify, the problem page, the trigger payload) and evidence is migrated forward when a report at a newer version arrives.
