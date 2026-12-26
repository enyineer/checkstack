---
title: "On-call"
description: "How to ask who is on call, and how to add a schedule provider or a paging-sync provider from your plugin."
---

The on-call plugin (`oncall-common`, `oncall-backend`, `oncall-backend-api`, `oncall-frontend`) owns schedules, rotations, overrides, escalation policies and the attachments that tie them to systems, groups and teams. This page covers the pure resolution, the `ScheduleProvider` and `PagingSyncProvider` extension points and the contracts other plugins call.

## Packages

| Package | Owns |
| --- | --- |
| `@checkstack/oncall-common` | Access rules, the RPC contract, schemas and the **pure resolution** (`resolution.ts`, `time.ts`) |
| `@checkstack/oncall-backend-api` | The `ScheduleProvider` and `PagingSyncProvider` interfaces and their extension points, `ExternalUserRef` |
| `@checkstack/oncall-backend` | Postgres schema, the built-in provider, the orchestration, the page sync outbox, the router, the "My tasks" source |
| `@checkstack/oncall-frontend` | Schedule and policy editors, the timeline, the "On call" cards |

On-call is a domain plugin. It depends on catalog and auth; neither depends on it. A plugin that needs to know who is on call calls the `OncallApi` client or contributes through `oncall-backend-api`, never `oncall-backend`.

## Resolution

Resolution is pure and lives in `@checkstack/oncall-common`, so the frontend previews an unsaved schedule with the exact code the backend runs.

```ts
import {
  computeScheduleSegments,
  segmentsToShifts,
  shiftsAt,
  resolveAttachment,
  precedenceForSystem,
  buildEscalationChain,
} from "@checkstack/oncall-common";

// Who is on call on a native schedule in [from, to): overrides over layers.
const { final } = computeScheduleSegments({
  layers, // priority order: position 0 wins
  overrides, // the newer of two overlapping overrides wins
  timeZone: "Europe/Berlin",
  from,
  to,
});
const onCallNow = shiftsAt({ shifts: segmentsToShifts({ segments: final }), at: now });

// Which attachment answers for a system: system > group > owning team.
const found = resolveAttachment({
  precedence: precedenceForSystem({ systemId, groupIds, teamIds: [ownerTeamId] }),
  attachments,
});
```

Handoffs and restriction windows are read on the local calendar of the schedule's time zone (`Intl`, no dependency). A daily rotation across a DST change has a 23 or 25 hour shift; a wall time that does not exist resolves to a nearby real instant, the same on every pod.

## The ScheduleProvider extension point

Schedules Checkstack runs itself and schedules that live in GoAlert or PagerDuty are served through one interface, so resolution never branches on where a schedule lives. The built-in provider registers through the same extension point as an external one; the only difference is `kind: "builtin"`, which only the `oncall` plugin may declare.

A provider is a registry entry (`RegistryDefinition`), so it has a `label`, `description`, `icon` and `docsUrl` (all `Text`), a versioned `config`, and declared `capabilities`:

```ts
// @checkstack/oncall-backend-api
export interface ScheduleProvider<TConfig = unknown>
  extends RegistryDefinition<TConfig, ScheduleProviderCapabilities> {
  kind?: "builtin" | "external"; // default "external"
  capabilities: { shifts: boolean; alerts: boolean };
  testConnection(args: { config: TConfig }): Promise<ConnectionTestOutcome>;
  /** capabilities.shifts */
  listSchedules?(args: { config: TConfig; cursor: string | null }): Promise<{
    schedules: readonly ProviderSchedule[]; // id, name, description?, timeZone?, url?
    nextCursor: string | null;
  }>;
  listShifts?(args: {
    config: TConfig;
    externalScheduleId: string;
    from: Date;
    to: Date;
    cursor: string | null;
  }): Promise<{ shifts: readonly ProviderShift[]; nextCursor: string | null }>;
  /** capabilities.alerts */
  createAlert?(args: CreateAlertArgs<TConfig>): Promise<{ externalAlertId: string }>;
  resolveAlert?(args: { config: TConfig; externalServiceId: string; externalAlertId: string }): Promise<void>;
}
```

An external provider plugin depends on `@checkstack/oncall-backend-api` and registers in `init`. The handle is bound to the calling plugin, so there is no `pluginMetadata` argument:

```ts
import { scheduleProviderExtensionPoint } from "@checkstack/oncall-backend-api";

env.getExtensionPoint(scheduleProviderExtensionPoint).register(goalertProvider);
```

The extension point id is `oncall.scheduleProvider`.

- **Qualified ids.** `id` is the plugin's local id. The stored and served id is `<pluginId>.<id>` (`oncall-goalert.goalert`), stored on every schedule that mirrors the provider and on its user mappings. A duplicate throws and names both plugins, and a plugin's providers leave with it on uninstall. The built-in one is `oncall.native` (`NATIVE_SCHEDULE_PROVIDER_ID` in `@checkstack/oncall-common`).
- **Capabilities are declared, not inferred.** `capabilities.shifts` means `listSchedules` and `listShifts` exist, `capabilities.alerts` means `createAlert` and `resolveAlert` exist. Registration rejects a provider whose flags and methods disagree, and the editor shows only providers that declare `shifts` as a source and only schedules whose provider declares `alerts` as a hand-off target.
- **Paging.** Every list returns a page and a `nextCursor`; the host walks the pages (at most 100) and fails loudly on a repeated cursor. A provider with a small answer returns everything and `nextCursor: null`.
- **Users.** `ExternalUserRef` carries `externalId`, `name`, `email` and, when the provider already knows the Checkstack user, `checkstackUserId`. Everyone else is mapped by a manual mapping (table `external_user_mappings`), else by verified email. An unmapped person is shown by name and cannot be paged.
- **Config.** The host resolves the integration connection a schedule points at (secrets included), parses it with the provider's versioned `config` (tolerating bounds tightened since it was saved) and hands the result to every method. A provider never sees a connection id. The stored connection config itself belongs to the integration platform. See [Writing an on-call schedule provider](/checkstack/developer-guide/backend/oncall-schedule-providers/).
- **Test.** `testConnection({ config })` is exposed as `testScheduleProvider`; a check that cannot connect is a failed result, not an error.
- **Caching.** Shifts of an external schedule are read through the shared platform cache for one minute, with the window widened to a five-minute grid so nearby reads share an entry. The schedule's `updatedAt` is part of the key. Nothing is cached in process memory.
- **Failure.** A schedule whose provider is not installed fails the read with an error. It is never answered as "nobody is on call".

## Reads other plugins use

`OncallApi` is the client definition. The reads are service-callable:

| Procedure | Answers |
| --- | --- |
| `whoIsOnCallForSystem` | Current and next shifts, the escalation chain, and where the answer came from |
| `whoIsOnCallForGroup`, `whoIsOnCallForGroups` | The same for a system group (the bulk form backs the groups table) |
| `whoIsOnCallForTeam` | The same for a team |
| `whoIsOnCallForSchedules` | Who is on call right now on up to 200 schedules, by schedule id. `unknownReason` is set when a provider could not answer: that is never "nobody" |
| `listShifts` | Final shifts and, for a native schedule, each layer's shifts |
| `myShifts` | The caller's own shifts |

```ts
env.registerInit({
  clients: { oncall: OncallApi },
  deps: {},
  init: async () => {},
  afterPluginsReady: async ({ clients: { oncall } }) => {
    const answer = await oncall.whoIsOnCallForSystem({ systemId });
    // answer.current: who is on call now; answer.escalation: the chain by level
  },
});
```

Access follows the target: `whoIsOnCallForSystem` needs read on that system, the group procedures read on that group, and attaching to a system or group needs manage on it. Schedules and policies are team-scopable resources (`oncall.schedule`, `oncall.policy`).

## The PagingSyncProvider extension point

A paging-sync provider mirrors the page lifecycle to an external incident system (PagerDuty, Opsgenie style) and takes acknowledgements and resolutions back. It is separate from the schedule provider: a schedule provider reads WHO is on call, a paging-sync provider reports WHAT happened to a page. See [Writing a paging-sync provider](/checkstack/developer-guide/backend/oncall-paging-sync-providers/) for the contract, the delivery guarantees and the inbound callbacks.

```ts
import { pagingSyncProviderExtensionPoint } from "@checkstack/oncall-backend-api";

env.getExtensionPoint(pagingSyncProviderExtensionPoint).register(pagerDutyProvider);
```

The PagerDuty names here are an example; no such plugin ships.

Which provider and connection receive pages is configured as paging-sync targets (`paging_sync_targets`, procedures `listPagingSyncTargets`, `createPagingSyncTarget`, ...), an instance-wide setting that needs the global policy manage rule. Every page is mirrored to every enabled target.

## Automations

Hook-backed triggers `on_call_changed`, `page_opened`, `page_acknowledged`, `page_declined`, `page_escalated`, `page_expired` and the actions `page_system` and `assign_problem` are registered through the automation extension points.

## Lifecycle announcements

Schedules and escalation policies announce `core.resource.created`, `updated` and `deleted` for `oncallResourceTypes.schedule` and `oncallResourceTypes.policy` (ids only). Overrides and attachments are sub-entities: adding or removing an override is an `updated` of the schedule with `changedFields: ["overrides"]`, and setting, replacing or removing an attachment is an `updated` of the linked schedule and policy with `["attachments"]`. Deleting a schedule also announces `updated` (`["levels"]`) for the policies whose levels named it. Cleanups announce too: a deleted system, group, team or user updates the schedules and policies they were attached to.

```ts
onHook({
  hook: coreHooks.resourceDeleted,
  listener: async ({ resourceType, ids }) => {
    if (resourceType !== oncallResourceTypes.schedule) return;
    await forgetSchedules({ ids });
  },
  options: { mode: "work-queue", workerGroup: "my-schedule-cleanup", staleAfterSeconds: "never" },
});
```

The domain hook `oncall.on-call.changed` fires when who is on call for a schedule changes.

## Hook payloads and new values

`oncall.page.opened` carries `source` as an open string (`problem`, `manual` or `automation` today). A later release may add a value, and a queued delivery written by a newer release must still parse on an older pod, so a subscriber MUST ignore a value it does not know. The same rule applies to the `via` of an acknowledgement and to the event type a paging-sync provider receives.

## Inside the platform

To change the platform itself, read [On-call internals](/checkstack/developer-guide/internals/oncall/).
