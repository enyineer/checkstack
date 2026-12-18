# WPX backends: ONCALL status

Scope: `core/oncall-*`, `plugins/oncall-goalert-backend`. Items: 3 (paging-sync provider), 7 (O1-O5, X3, X4, X5, X7, X9, K2).

## Changed APIs (old -> new)

`@checkstack/oncall-backend-api`
- Extension point id `oncall.schedule-providers` -> `oncall.scheduleProvider` (camelCase noun per the registries rule); `registerScheduleProvider(provider, pluginMetadata)` -> `register(provider)` on a handle bound to the calling plugin (X9).
- `ScheduleProvider`: now a `RegistryDefinition` (X4/O1: `label`, `description`, `icon`, `docsUrl` as `Text`, `order`, ...). `configSchema: ZodType` -> `config: Versioned<T>` (X5); the host resolves the connection, parses it with `config` (`parseStoredConfig`, tolerant of tightened bounds) and passes the parsed value to every method. New `kind?: "builtin" | "external"` (O5), `capabilities: { shifts, alerts }` replacing optional-method detection (O3; registration rejects flags that disagree with the methods), `test({ config })` -> `ConnectionTestOutcome` (O4). `listSchedules`/`listShifts` take a `cursor` and return `{ schedules, nextCursor }` / `{ shifts, nextCursor }` (O2; schedules carry `description?`, `timeZone?`, `url?`). `createAlert` also gets `severity`, `priority`, `escalationTarget`, `links` (O3).
- New `pagingSyncProviderExtensionPoint` (`oncall.pagingSyncProvider`), `PagingSyncProvider` (RegistryDefinition, `capabilities: { inbound, services }`, `test`, `syncPage({ config, page, event, link, externalServiceId, idempotencyKey })`, `listServices`, `bindInbound`), `PageSyncEvent`/`PageSyncPage`/`ExternalPageLink`, `PagingSyncInbound` (`acknowledge`, `resolve`, `openLinks`; bound per provider, idempotent).
- Removed (X7): `NATIVE_SCHEDULE_PROVIDER_ID` (now the qualified constant `oncall.native` in `@checkstack/oncall-common`). The shape-validation helpers live in `oncall-backend` (`provider-shape.ts`), not in the contract package.

`@checkstack/oncall-common`
- Provider ids are qualified: `NATIVE_SCHEDULE_PROVIDER_ID = "oncall.native"`; `ScheduleProviderIdSchema` max 200.
- `listScheduleProviders` -> `{ id, kind, label, description?, icon?, docsUrl?, capabilities }[]` (was `{ id, external }`); new `testScheduleProvider`; `listProviderSchedules` entries gain `description`, `timeZone`, `url`.
- New procedures (global policy manage rule, instanceAccess global): `listPagingSyncProviders`, `listPagingSyncConnections`, `listPagingSyncServices`, `testPagingSyncConnection`, `listPagingSyncTargets`, `createPagingSyncTarget`, `updatePagingSyncTarget`, `deletePagingSyncTarget`. `PageDetail.syncLinks` (where a page is mirrored, state `synced | pending | failed`, last error). `Attachment.externalPriority` / `externalEscalationTarget` (+ inputs on the three `set*Attachment` procedures).
- K2: `oncall.page.opened` `source` is an open string (`pageSourcePayloadSchema`, documented "unknown values must be ignored"); `PageAckVia` gains `external`; `PAGE_EVENT_TYPES` gains `sync_failed`. New route `oncallRoutes.pagingSync` (Incidents > Paging sync; tour-exempt with a reason).

`@checkstack/oncall-backend`
- Registries are `createOwnedRegistry` with `idMode: "prefix"` (`oncall.scheduleProvider`, `oncall.pagingSyncProvider`); `integrationProviderIdOf` removed (the schedule provider's qualified id IS the integration connection kind). `"native"` branches replaced by `provider.kind === "builtin"` (`providers.isBuiltin`, `lookupProvider`). The resolver, alert hand-off, provider router, router, triage task source use the provider handle (`connectionId` in, parsed config handled by the host).
- Paging engine records every lifecycle event to the sync outbox; a failing alert hand-off is put on the page timeline (`sync_failed`, without the provider's error text), no longer only logged.
- `oncall-frontend`: labels/kinds/capabilities come from `listScheduleProviders` (no hard-coded `KNOWN_LABELS`), new Paging sync page, "Mirrored to" section and `sync_failed` line on the page detail, alert priority / escalation target inputs on attachments.
- `plugins/oncall-goalert-backend`: one `GOALERT_CONNECTION_CONFIG` (Versioned) shared by the integration provider and the schedule provider; declares `capabilities: { shifts: true, alerts: true }`, `test`, single-page lists; severity/priority/escalation/links ride in the alert details (GoAlert's generic API has no such fields).

## Migrations (generated with `bun run --filter '@checkstack/oncall-backend' generate`, append-only)

- `0004_light_slyde.sql`: new tables `paging_sync_targets`, `page_external_links`, `page_sync_outbox`; `schedules.provider_id` default `oncall.native`; data SQL from `qualifyIdsSql`: `schedules.provider_id` `native` -> `oncall.native`, `goalert` -> `oncall-goalert.goalert`; `external_user_mappings.provider_id` `goalert` -> `oncall-goalert.goalert`. Ids of providers with no known owner plugin are left as stored.
- `0005_shocking_rictor.sql`: `attachments.external_priority`, `attachments.external_escalation_target`.
- Populated-DB check: `core/oncall-backend/src/provider-id-migration.it.test.ts` (CHECKSTACK_IT) builds the DB with the chain up to 0003 (a truncated copy of the migrations folder), inserts schedules/mappings the way the previous release wrote them (native, goalert, an unknown `pagerduty`, a row relying on the old column default), applies 0004 and 0005 and asserts every row; also re-applies the data statements (idempotent), migrates a fresh database with the full chain, and pins the schema default to the constant. Run against the IT Postgres: 4 pass. The existing `oncall-migration.it.test.ts`, `service.it.test.ts`, `paging.it.test.ts` pass too.

## Guards added

- `scripts/oncall-provider-ids.test.ts`: no source compares/assigns the unqualified ids `native`/`goalert`, `oncall.native` is defined once (+ the drizzle default), migration 0004 covers both tables, both provider registries are owned `prefix` registries.
- `scripts/plugin-facing-object-args.test.ts`: `core/oncall-backend-api` added to the walked contract entries (one typed object per call); no allow-list entry needed.
- `paging-sync-flow.test.ts` "every lifecycle event type is mirrored": every `SYNC_EVENT_TYPES` entry reaches the provider as its event and the paging engine records all of them over a page's life (a new event type cannot be added without both).
- `core/oncall-common/src/hooks.test.ts`: `source` tolerates unknown values.
- Existing guards stay green for my packages: `registry-owned`, `backend-api-surface` (its oncall entry belongs to WP5a), dependency direction, `check-tour`, `check-manage-capabilities`, `check-ai-exposure`, `check-input-bounds`, `check-api-docs`, `check-ia-placement`, `check-docs-ui-paths`, `typecheck:references:check`.

## Tests

- `providers.test.ts`, `provider-router.test.ts`, `alert-handoff.test.ts`, `validation.test.ts`, `on-call.test.ts` etc. updated to the new shapes (+ capability mismatch, builtin ownership, qualified ids, paging helper, stale-connection message, test() as result).
- New: `paging-sync-flow.test.ts` (end-to-end over fakes with the fixture provider: page opened -> provider payload; ack in oncall -> provider ack with person and link; external ack -> oncall ack, idempotent, no echo, mapped / unmapped actor; external resolve; provider throws -> retried, recorded on row + timeline, ordering preserved, gives up after 8 and continues; lease; sweep; queueing failure surfaced; target disabled; uninstall removes the provider; foreign provider cannot touch another provider's pages), `paging-sync-providers.test.ts` (qualified id, duplicate names both plugins, shape issues, bindInbound bound/rolled back, test(), services paging), `paging-sync-router.test.ts`, `paging-sync.it.test.ts` (real Postgres: enqueue except origin, order, racing claims -> exactly one winner, lease expiry, links, cascades, unique name, pipeline over real tables), `provider-id-migration.it.test.ts`, frontend `PagingSyncPage.test.tsx`, `paging-sync.logic.test.ts`, page detail "Mirrored to" test.
- The fixture provider is `core/oncall-backend/src/fixtures/paging-sync-fixture.ts` (a test-only module, imported by tests only, registered by nothing at runtime).

## Docs

`developer-guide/backend/oncall.md` (extension points, qualified ids, capabilities, paging-sync state and scale, hook value rule), `oncall-schedule-providers.md` (rewritten for the new contract), new `oncall-paging-sync-providers.md`, `registries.md` (table rows, camelCase noun rule), extension catalog pages (`oncall-backend-api`, `all-extension-points`, `extension-catalog`, hand-edited because the generator refuses on other packages' missing JSDoc), user docs: new `user-guide/guides/mirror-pages-to-an-incident-system.md` (+ guides index card, on-call concept link), `connect-goalert.md`, `on-call.md`. No scaffolder template exists for oncall or schedule providers (`core/scripts` has none).

## Changesets

`.changeset/oncall-providers-extensibility-1-0.md` (oncall-backend-api and oncall-common major with `BREAKING CHANGES:` per AGENT-RULES and `scripts/check-changesets.ts`; oncall-backend, oncall-frontend, oncall-goalert-backend minor; says `api-snapshots/oncall.v1.json` was accepted with `--accept-breaking`), `.changeset/oncall-providers-docs-index.md` (ai-backend patch). `api-snapshots/oncall.v1.json` and the five `exports-snapshot.json` files of my packages regenerated. I did NOT run `generate:docs-index`.

## Considered and accepted

1. **`listServices` is not on `ScheduleProvider`.** The brief said "if needed by the paging provider": the service is chosen when creating a paging-sync TARGET, so `listServices` lives on `PagingSyncProvider` (`capabilities.services`, `listPagingSyncServices`). The alert hand-off identifies its service by the integration key secret on the attachment (GoAlert), which has no list.
2. **X5 for oncall persists no provider config of its own.** A schedule stores only `providerConfigRef` (an integration connection id); the stored connection config belongs to the integration platform (it already requires a Versioned `config` per connection kind). `ScheduleProvider.config` / `PagingSyncProvider.config` is the Versioned shape the resolved connection is parsed with, shared with the integration provider so they cannot drift, so no oncall data migration is needed for X5.
3. **`NATIVE_SCHEDULE_PROVIDER_ID` stays as a constant, in oncall-common.** Persisted storage needs the id (column default, `listAllSchedules` filter, the editor's default). The platform decides behaviour from `kind: "builtin"` wherever a registry is in scope; the guard test pins the constant to one definition plus the drizzle default (drizzle-kit cannot import runtime values from oncall-common, so the schema carries the literal, pinned by `provider-id-migration.it.test.ts` and the guard).
4. **Ids of unknown (third-party) providers are not rewritten by 0004.** There is no way to derive their owner plugin, and no third-party provider exists yet (PLAN: only native and GoAlert ship). They keep working only if a plugin registers an id equal to the stored one, which a `prefix` registry never does; they would have to be re-pointed by an admin. The test pins that they are left as stored (no data loss).
5. **Paging-sync targets are instance-wide (every page goes to every enabled target).** Per-system or per-severity routing is additive later (`paging_sync_targets` can gain filter columns); the global manage rule is deliberate because a target decides where every page's content goes.
6. **Inbound webhooks need the provider plugin's own route.** The platform gives a provider the bound callbacks (`PagingSyncInbound`) and `openLinks` for polling; the HTTP route itself is the provider plugin's (no generic webhook router exists in this repo). The fixture drives the callbacks directly.
7. **Providers' `Text` labels vs the oncall-frontend fallback.** While the provider list is loading, or after an uninstall, the label falls back to the capitalised local part of the id (`Goalert`), pinned by a test.

## Not done

Empty, with these notes:

- Full `bun run typecheck` / `bun run lint` of the whole repo is shared with four other agents; results for my packages are below. Errors in other packages are not caused by this change.
- Not in my scope and left alone as instructed: `core/oncall-backend/src/acknowledge-action.ts` and the `acknowledgeOnHome` call site in `index.ts` (WP5a).
