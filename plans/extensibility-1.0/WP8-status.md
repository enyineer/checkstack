# WP8 status (plugin tooling, API-stability guards, leftovers)

Detail files from the two sub-agents: `WP8-A5-status.md` (status-page renderers) and `WP8-scaffold-families-status.md` (families, H9, H10, guard 7).

## Part A: leftovers

| # | Item | Outcome | Evidence |
|---|---|---|---|
| A1 | `problems/triggers.test.ts` hook naming | Fixed in the test. Code was right: the persisted trigger event stays `flapping` (automation trigger id `problem_flapping`), the hook id is past tense `problems.problem.flapped` with `legacyIds: ["problems.problem.flapping"]`; `queueId` stays the old id. No hook id or trigger id is stored (grepped schemas), so no migration. | `core/problems-backend/src/triggers.test.ts` (asserts the hook segment, `legacyIds`, `queueId`) |
| A2 | `check:changesets` | `catalog-dependency-dashboards-embed-lifecycle.md`: catalog-backend and dependency-backend are `major` (they lose exports), the list stays. | `bun run check:changesets` green |
| A3 | `enable_assignment` / `disable_assignment` emit `core.resource.updated` | `HealthCheckService.setAssignmentEnabled` now runs in a transaction with an `inTransaction({ tx })` hook; the actions call `emitResourceLifecycle({ ..., tx, changedFields: ["assignments"] })`; nothing is emitted when no row matched. | `core/healthcheck-backend/src/service.ts`, `automations.ts`, `automations.test.ts`; `scripts/resource-lifecycle-emission` and `outbox-emission-tx` green |
| A4 | voice IT boots; write+outbox IT | The harness now provides the REAL storage service: `createHeadlessStorageService` over a real `storage_object` index (Postgres, storage-backend migrations) and the real `storage-local.local` adapter on a temp dir. Also fixed the stale `fake` -> `voice.fake` provider id. New IT: call-flow create/update/delete commit with exactly one outbox row each, and a failing emission after the insert rolls back flow and row (through the real router). Automation: `automation-writes.it.test.ts` (create/update/delete commit with one row; failure after insert rolls back row and write, also update and delete). Shared helper `createHookOutboxTable` / `createOutboxEmitHook` / `readHookOutbox` in `@checkstack/test-utils-backend`. Proof: removing `tx` from the automation create emission failed 2 tests ("emitted without the write's transaction"). | `core/voice-backend/src/voice.it.test.ts` (11 pass), `core/automation-backend/src/automation-writes.it.test.ts` (3 pass) against a throwaway `postgres:16-alpine` (`wp8-it-pg`, stopped) |
| A5 | status-page domain renderers | Done by a sub-agent, see `WP8-A5-status.md`: renderers live in incident-, maintenance- and healthcheck-frontend, contributed through lean public Module Federation remotes the custom-domain bundle loads; persisted widget ids unchanged; Playwright spec + screenshots in `plans/extensibility-1.0/screenshots/`. WP7 "Considered and accepted" item 1 is obsolete. | `core/e2e/tests/status-page-owner-renderers.spec.ts` |
| A6 | `x-*` hint names | They ARE written by plugin authors (`.meta({ "x-secret": ... })`, `ConfigMeta`). The 33 `ConfigMeta` keys are now in the contract-ids snapshot (`configHints`). Proof: renaming `x-width` failed the guard. | `scripts/lib/frontend-contract-ids.ts`, `scripts/fixtures/frontend-contract-ids.json`, `scripts/frontend-contract-ids.test.ts` |

## Coordinator decisions (added during the run)

1. Embed widget lifecycle hooks stay as built (plugin install = `created`, surface toggle = `updated`, uninstall = `deleted`); `docs/.../backend/hooks.md` now states the mapping.
2. `problems.problem.closed` renamed `problems.problem.resolved` (with `flapping` -> `flapped`): `problems-common/src/triggers.ts` (`legacyIds`, `queueId` pinned to the oldest id, covered by `triggers.test.ts` and `persisted-ids.b7`). The persisted part is the AUTOMATION TRIGGER id, not the hook id (no hook id is stored): `automation.problem_closed` -> `automation.problem_resolved`. New append-only migration `core/automation-backend/drizzle/0022_rename_problem_closed_trigger.sql` (generated with the package `generate --custom`, data SQL hand-added) rewrites `automations.definition`, `automation_runs` (trigger_id, trigger_event_id), wait locks, dwell timers, window events and run state; the trigger keeps `problem_closed` as an alias (so GitOps files resolve). IT on populated data: `core/automation-backend/src/rename-problem-closed-migration.it.test.ts` (rewrites, leaves look-alikes, idempotent). Updated: trigger registration, `automationPrimitiveIds.problemResolved`, oncall listener, AI guidance, tests, docs (`hooks.md`, `problems.md` developer and user guide, `automations.md`), registry-id-stability snapshot (regenerated with the real generator), docs index. Remaining `problem_closed` / `problem.closed` hits: the `legacyIds` entry, the alias, the migration and its IT, "formerly" notes in docs/changeset and the persisted-ids baseline snapshot. The timeline event, problem state and `closedAt` stay `closed`. The oncall queue worker group `oncall-problem-closed` is a persisted queue group name and was deliberately not renamed. Changeset `wp8-problems-resolved.md`: `problems-common` and `automation-backend-api` are MAJOR (the repo's check refuses a BREAKING CHANGES list without a major bump), the rest minor/patch.

## Part B: tooling

| Item | Outcome |
|---|---|
| H1 API report | `core/scripts/src/api-report/` (extract with the TypeScript checker: normalized declarations, inferred return types, const types, class members without bodies; long types stored as prefix + sha1), `scripts/generate-api-report.ts`, `api-report/*.api.md` (79 packages: frontend-api, backend-api, common, ui, every `*-common` and `*-backend-api`). Scripts: `generate:api-report`, `generate:api-report:check` (in `bun run check` and `pr-checks.yml`), `check:api-report` (base compare, advisory, CI step "Plugin API base compare"). Enforce with `--enforce` or `API_REPORT_ENFORCE=1` (documented in `api-versioning.md` and the script header). Tests: `core/scripts/src/api-report/api-report.test.ts` (removed export, changed declaration, added export passes). |
| H9 zod and shared deps | Done by the families agent (templates `^4.2.1`, `apiVersion` from `PLUGIN_API_VERSION`, `template-contract.test.ts`). Doctor: `auditHostSharedDeps` (every plugin type; `HOST_SHARED_DEPENDENCIES.zod = ^4.2.1`), tests in `compat.test.ts`. |
| H10 families | Done by the families agent: 13 families in the `PLUGIN_FAMILIES` registry, `--family` in `bun run create` and `create-checkstack-plugin`, every family typechecks, tests and passes doctor in `scaffold-families.typecheck.test.ts`; doctor classifies the single-package layout. |
| H11 remote names | Derivation unchanged (moved verbatim to `@checkstack/common`, `mfRemoteName`). `findRemoteNameCollisions`; install refuses a collision (`remote-name-collision` issue, `checkRemoteNameCollisions` in the compatibility checker; the install path also reads the installed package names); doctor `auditRemoteNames`. Tests in `compatibility-checker.test.ts`, `doctor/compat.test.ts`. |
| G2 type / apiVersion | `CHECKSTACK_PACKAGE_TYPES` (incl. `tooling`) is the one vocabulary; discovery (`NON_LOADABLE_PACKAGE_TYPES`) and the dev server use it; `pluginPackageTypeSchema` stays the installable five and says why `tooling` is rejected. `checkstack.apiVersion` added (schema, install and boot compatibility check refuses a newer one, doctor flags missing/malformed/newer plus unknown `checkstack.*` fields, scaffolds emit it). Guard: `scripts/checkstack-package-types.test.ts` (ESLint rule list equals the shared list; proof: removing `tooling` from the rule failed it). |
| X7 satellite-backend-api | New `core/satellite-backend-api` (capability and check-bridge contracts and extension points). Moved, no re-exports; healthcheck-, telemetry-, logstream-, metricstream-, tracestream-backend import it; references and export snapshots regenerated; docs and dependency-direction table updated. |
| migrations dry run | `bun run migrate:dry-run`: snapshots every `drizzle/` folder from disk (uncommitted files included), runs the generators, fails if they created/changed/removed anything, always restores. Passes now with the uncommitted drizzle files. Tests in `migrate-generate.logic.test.ts`. |

## Guards added in WP8 (and failure proof)

1. `scripts/platform-no-plugin-id-literals.test.ts` (guard 1): derived domain plugin ids, scanned in platform, shell and foundation packages incl. `core/frontend`, `core/backend`, `core/ui`. Proof: a `"healthcheck.check-failing"` literal in `core/ui` failed it. 36 files are allow-listed with a reason each (migrations of persisted ids, access presets, foreign resource type strings, examples in prose); stale entries fail.
2. `scripts/platform-source-imports.test.ts` (guard 2): source imports of domain packages in any form and relative paths out of the package. Proof: `import "@checkstack/catalog-common"` in `core/ui` failed it. Five entries (composition-root globs, build-time helpers), each with a reason.
3. `scripts/extension-point-contract.test.ts` (guard 3): object form, literal id, description and `since`, id qualified by the owning plugin, unique. Together with the existing `plugin-facing-object-args.test.ts`, now covering EVERY `*-backend-api` package (it used to list eight by hand; the three new findings were fixed: `ToolValidationError({ message, issues })`, `BoundTelemetrySink.emit({ signal, records })`, `FetchFn` allowed as the platform fetch shape). Proof: an unqualified id (`"scope"`) failed it. 62 extension points received descriptions and `since`.
4. `scripts/closed-union-registry-ids.test.ts` (guard 6): `z.enum` or string unions that list registered qualified ids or plugin ids. No offender exists today. Proof: an enum of two plugin ids failed it.
5. `scripts/registries-unregister-on-uninstall.test.ts` (guard 8): each of the 88 owned registries needs a non-integration test in its package that calls `unregisterByOwner` / `unregisterAllRegistriesByOwner` and names it. It FOUND a real gap: `ai.configRegistryValidator` had no test; the registry moved into `config-registry-validators.ts` with `config-registry-validators.test.ts` (own-namespace verify, duplicate throws, uninstall forgets).
6. `scripts/checkstack-package-types.test.ts` (G2).
7. API report tests (`core/scripts/src/api-report/api-report.test.ts`), doctor tests (apiVersion, host-shared deps, remote names), compatibility-checker tests (apiVersion, remote name collision), `migrate-generate.logic.test.ts` (dry run), `frontend-contract-ids` (configHints).
8. From the sub-agents: `scripts/public-renderer-remotes.test.ts` and the extended `scripts/platform-no-domain-literals.test.ts` (A5); `scaffold-families.typecheck.test.ts`, `template-contract.test.ts`, `public-imports.test.ts`, `families.test.ts` and the doctor single-package tests (guard 7, H9, H10).

Proposed guard 4 (API report) and 7 (scaffold typechecks per family) are the API report and the families test above; guard 5 (frontend contract ids) already existed from WP7 and gained `configHints`.

## Allow-list review (nothing hidden)

- `registry-owned.test.ts` `EXEMPT`: empty. `STORE_PACKAGES` holds one entry (healthcheck strategies and collectors live in `healthcheck-execution`, which uses the owned store).
- `plugin-facing-object-args.test.ts` `ALLOWED` (10): logger methods (message + context), the platform `fetch` and `FetchFn`, `HookListener` (payload, meta), `toJsonSchema` (schema + options bag), `worseVerdict` (symmetric comparison). All standard shapes; none is a contribution method.
- `automation-contract-surface.test.ts` `GLOBAL_ALLOWED` (3): entity kinds and the four target dimensions are persisted short ids (data never breaks) and every other contributed id is validated as qualified; the health-state slot is single. Accepted.
- `qualified-platform-ids.test.ts` `ALLOWED` (2): `secrets-backend/backend-config-store.ts` and `storage-common/settings.ts` hold the bare legacy ids ONLY to migrate stored settings. Accepted.
- `slot-labels-are-text.test.ts` `ALLOWED`: runtime data (resolved names, column headers, user-authored titles), not definition labels. Accepted.
- `status-page-embed-no-domain-literals.test.ts`: two files name `catalog.system` as the page's access parent (the universal parent type). Accepted.
- `platform-no-domain-literals.test.ts` `ALLOWED` (1): a display sort preference. Accepted.
- New allow-lists carry their reasons in the test files themselves (guards 1 and 2 above).

## Changesets

`wp8-extensibility-tooling.md` (breaking list: satellite exports moved, `mfRemoteName` moved, `ToolValidationError` and `emit` object args), `wp8-extension-point-descriptions.md`, `wp8-docs-index.md` (ai-backend patch), `wp8-statuspage-renderers*.md`, `wp8-scaffold-families.md`; `catalog-dependency-dashboards-embed-lifecycle.md` fixed.

## Docs

`api-versioning.md` (API report, base compare, apiVersion), `dependency-direction.md` (new guards, satellite-backend-api row), `plugin-distribution.md` (remote names), `plugin-doctor.md`, `satellite.md`, `satellite-telemetry.md`, `telemetry-sources.md`; the sub-agents' pages (`status-pages.md`, `plugin-families.md`).

## Considered and accepted

- `check:plugin-pack` stays opt-in by `pack` script (G3): not assigned to WP8 and unchanged.
- The API report's base compare cannot tell an additive change to an existing declaration from a breaking one; a maintainer reviews each finding (documented). It is advisory until 1.0.
- Guard 1 scans qualified ids only (`"<plugin>.x"`); bare ids are ordinary words.


## Verification (final run)

- `bun run typecheck`: exit 0. `bun run lint`: exit 0.
- `bun run test` (full): 26257 pass + 2248 pass, 0 fail (the earlier run's 3 failures were fixed: the plugin-manager orchestrator test db mock, a docs link to the renamed satellite catalog page; the `typecheck exited with code 3` line in the log is a plugin-pack test fixture).
- `bun run check`: every step passes except `check:migrations`, which fails only because the drizzle files (including 0022) are uncommitted. `bun run migrate:dry-run` passes ("40 packages with migrations, all in step with their schema"). `check:plugin-pack` passes (81 packages) after the voice IT stopped depending on `storage-local-backend`.
- IT against a throwaway `postgres:16-alpine` I started and stopped (`wp8-it-pg`): `voice-backend` 24 pass (incl. the 2 new write-path tests; I also fixed a stale `clips.it.test.ts` that expected built-in pronunciations the platform no longer ships), `automation-backend` 33 pass (new `automation-writes.it`, `rename-problem-closed-migration.it`), `problems-backend` 37 pass, `healthcheck-backend` 57 pass. The A5 sub-agent ran its own Playwright run on its own container.
- Playwright full suite (`bun run test:e2e`, ephemeral Testcontainers Postgres): 360 passed, 11 skipped (Linux-only fixture installs), 0 failed.
- Generators run with the real scripts: `generate:docs-index`, `generate:extension-catalog`, `generate:export-snapshots`, `generate:api-snapshots`, `generate:sdk`, `generate:api-report`, `typecheck:references:generate`, `registry-id-stability` baseline, `frontend-contract-ids`.

Voice IT note: the harness uses the REAL storage platform (object index in Postgres, streaming service, adapter registry and settings) with a small folder adapter on the real `StorageBackend` contract instead of `plugins/storage-local-backend`, because `check:plugin-pack` forbids a platform backend depending on another plugin's backend, even as a devDependency.

## Not verified / not done

- `check:migrations` itself (needs the drizzle files committed); `migrate:dry-run` is the pre-commit equivalent.
- The api-report base compare could not be exercised against `origin/main` (it has no reports yet: "nothing to compare"); it is covered by unit tests of `compareApi`.
- `check:plugin-pack` stays opt-in by `pack` script for packages without one (G3), not assigned to WP8.
