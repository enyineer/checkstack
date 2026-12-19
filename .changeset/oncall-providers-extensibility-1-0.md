---
"@checkstack/oncall-backend-api": major
"@checkstack/oncall-common": major
"@checkstack/oncall-backend": minor
"@checkstack/oncall-frontend": minor
"@checkstack/oncall-goalert-backend": minor
---

Freeze the on-call provider contracts for 1.0 and add the paging-sync provider extension point. The on-call contracts were never released as 1.0 before this change; the list below is what an author of the pre-release drafts must change. `api-snapshots/oncall.v1.json` was regenerated with `--accept-breaking` (the removed and reshaped procedures below).

New: paging-sync providers. `pagingSyncProviderExtensionPoint` (`oncall.pagingSyncProvider`) lets a plugin mirror the page lifecycle (opened, escalated, acknowledged, resolved, expired) to an external incident system (PagerDuty, Opsgenie style) and take acknowledgements and resolutions back through host-provided, provider-bound, idempotent callbacks (`PagingSyncInbound`). Delivery is durable and cluster-safe: a Postgres outbox (`page_sync_outbox`), one queue job per event, a row lease, ordered per page and target, retried (8 attempts) with every failure on the row and on the page timeline (`sync_failed`), plus a sweep for lost jobs. The external id and URL of a page are stored in `page_external_links`. Targets (provider, connection, optional service) are managed in the new **Incidents > Paging sync** page and the `listPagingSyncTargets`, `createPagingSyncTarget`, `updatePagingSyncTarget`, `deletePagingSyncTarget`, `listPagingSyncProviders`, `listPagingSyncConnections`, `listPagingSyncServices` and `testPagingSyncConnection` procedures (global policy manage rule). The page detail shows where a page is mirrored and how delivery is going (`PageDetail.syncLinks`).

BREAKING CHANGES:

- Schedule provider ids are plugin-qualified (`<pluginId>.<id>`): the built-in provider is `oncall.native` (`NATIVE_SCHEDULE_PROVIDER_ID`, now exported by `@checkstack/oncall-common`, no longer by `@checkstack/oncall-backend-api`) and GoAlert is `oncall-goalert.goalert`. Migration `0004` rewrites `schedules.provider_id` and `external_user_mappings.provider_id` (`native`, `goalert`); ids of unknown providers are left as stored. The built-in provider is recognised by `kind: "builtin"` (only the `oncall` plugin may declare it), not by its id.
- `scheduleProviderExtensionPoint`: the id is `oncall.scheduleProvider` (was `oncall.schedule-providers`) and `registerScheduleProvider(provider, pluginMetadata)` becomes `register(provider)` on a handle bound to the calling plugin.
- `ScheduleProvider` is a `RegistryDefinition`: `configSchema` becomes `config: Versioned<T>` (the connection config the host resolves and parses is passed to every method), new `label`, `description`, `icon`, `docsUrl` (`Text`), `kind`, declared `capabilities: { shifts, alerts }` (registration rejects flags that disagree with the methods) and `test({ config })` returning a `ConnectionTestOutcome`. Alerts are no longer detected by the presence of `createAlert`.
- `listSchedules` and `listShifts` return pages: `{ schedules, nextCursor }` and `{ shifts, nextCursor }` and take a `cursor`; schedules carry optional `description`, `timeZone` and `url`. `createAlert` also receives `severity`, `priority`, `escalationTarget` and `links`.
- `listScheduleProviders` answers `{ id, kind, label, description?, icon?, docsUrl?, capabilities }` instead of `{ id, external }`; new `testScheduleProvider`. `listProviderSchedules` entries gain `description`, `timeZone` and `url`. `createSchedule` defaults `providerId` to `oncall.native`.
- Attachments gain `externalPriority` and `externalEscalationTarget` (migration `0005`), passed to the alert hand-off.
- The `oncall.page.opened` hook carries `source` as an open string: subscribers must ignore a value they do not know. `PageAckVia` gains `external` and the page timeline gains the `sync_failed` event type; clients must ignore event types and `via` values they do not know.
- A failing alert hand-off is now put on the page timeline (`sync_failed`) instead of only being logged.
