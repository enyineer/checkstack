---
title: On-call
description: How on-call resolves who is on call, the schedule provider and paging-sync provider extension points, and the contracts other plugins use.
---

The on-call plugin (`oncall-common`, `oncall-backend`, `oncall-backend-api`, `oncall-frontend`) owns schedules, rotations, overrides, escalation policies and the attachments that tie them to systems, groups and teams. This page covers the data model, the pure resolution, the `ScheduleProvider` and `PagingSyncProvider` extension points and the contracts other plugins call.

## Packages

| Package | Owns |
| --- | --- |
| `@checkstack/oncall-common` | Access rules, the RPC contract, schemas and the **pure resolution** (`resolution.ts`, `time.ts`) |
| `@checkstack/oncall-backend-api` | The `ScheduleProvider` and `PagingSyncProvider` interfaces and their extension points, `ExternalUserRef` |
| `@checkstack/oncall-backend` | Postgres schema, the built-in provider, the orchestration, the page sync outbox, the router, the "My tasks" source |
| `@checkstack/oncall-frontend` | Schedule and policy editors, the timeline, the "On call" cards |

On-call is a domain plugin. It depends on catalog and auth; neither depends on it. A plugin that needs to know who is on call calls the `OncallApi` client or contributes through `oncall-backend-api`, never `oncall-backend`.

## Data model

All state is in Postgres, owned by the plugin, so every pod answers the same.

| Table | Holds |
| --- | --- |
| `schedules` | Name, time zone, provider (the qualified id `<pluginId>.<id>`: `oncall.native` or an external one such as `oncall-goalert.goalert`), provider config reference, external schedule id |
| `schedule_layers` | A native rotation layer: `position` (0 wins), start date, handoff time, rotation length and unit, `simultaneous`, restriction windows |
| `layer_participants` | Ordered users of a layer |
| `schedule_overrides` | One user on call between two instants |
| `escalation_policies`, `escalation_levels`, `escalation_level_targets` | Ordered levels with a timeout, an optional `call_flow_id` string reference, and targets (`schedule`, `user`, `team`) |
| `attachments` | One per `(target_kind, target_id)`: a schedule and an optional policy on a `system`, `group` or `team` |

The owning team of a schedule or policy is not a column: ownership is a relation tuple in the auth plugin, written by the create-mode `teamId` like every team-scopable resource.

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

An external provider plugin depends on `@checkstack/oncall-backend-api` and registers in `register()`. The handle is bound to the calling plugin, so there is no `pluginMetadata` argument:

```ts
import { scheduleProviderExtensionPoint } from "@checkstack/oncall-backend-api";

env.getExtensionPoint(scheduleProviderExtensionPoint).register(goalertProvider);
```

Registration is buffered, so load order does not matter. The extension point id is `oncall.scheduleProvider`.

- **Qualified ids.** `id` is the plugin's local id. The stored and served id is `<pluginId>.<id>` (`oncall-goalert.goalert`), stored on every schedule that mirrors the provider and on its user mappings. A duplicate throws and names both plugins, and a plugin's providers leave with it on uninstall. The built-in one is `oncall.native` (`NATIVE_SCHEDULE_PROVIDER_ID` in `@checkstack/oncall-common`). Unqualified ids stored by earlier releases (`native`, `goalert`) are rewritten by migration `0004`.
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
| `listShifts` | Final shifts and, for a native schedule, each layer's shifts |
| `myShifts` | The caller's own shifts |

```ts
registerInit({
  clients: { oncall: OncallApi },
  init: async ({ clients: { oncall } }) => {
    const answer = await oncall.whoIsOnCallForSystem({ systemId });
    // answer.current: who is on call now; answer.escalation: the chain by level
  },
});
```

Access follows the target: `whoIsOnCallForSystem` needs read on that system, the group procedures read on that group, and attaching to a system or group needs manage on it. Schedules and policies are team-scopable resources (`oncall.schedule`, `oncall.policy`).

## My tasks

The "You are on call for X" task on Home comes from `createOnCallTaskSource`, registered by `oncall-backend` through `triageTaskSourceExtensionPoint`, not from the catalog. It resolves the schedules the user takes part in, finds the systems whose effective attachment (system, group, owning team) is one of them, and keeps the systems the user may read. Native schedules are found with an indexed lookup on participants and overrides; external schedules go through the shared cache.

## Migration

The first migration turns system contacts labeled "on call" into native schedules, one-level policies and system attachments (see [On-call](/checkstack/user-guide/concepts/on-call/)). Ids are derived from the system id, so a re-run converges. The source contacts are not touched. The migration reads the `plugin_catalog` schema and guards on `to_regclass`, so a fresh install is a no-op; oncall declares a catalog client, which orders its chain after catalog's. `oncall-migration.it.test.ts` runs it against the real catalog migrations on a populated database.

## Paging

Pages, their timeline and the engine live in `oncall-backend` (`paging-service.ts`, `page-store.ts`, `jobs.ts`). The decisions are pure and live in `oncall-common/src/paging.ts`.

### State machine

`planOpen`, `planFrom` and `transition` take a state `{ status, level, cycle }`, a chain (levels with users, timeout, `callFlowId`; `repeatCount`) and an event, and return what to do. Levels that reach nobody are skipped without waiting, a timer for a position the page left is a `noop`, and an acknowledge, resolve or timeout of a closed page is a `noop`. The backend reads the chain fresh at every step, so an edited policy or a deleted user applies at the next step.

```ts
const result = transition({
  state: { status: "open", level: 0, cycle: 0 },
  chain,
  event: { type: "timeout", level: 0, cycle: 0 },
});
```

### State and scale

- A page, its events and the "on call changed" baseline are Postgres rows. A partial unique index on `dedupe_key` (`system:problem`) keeps one active page per system and problem.
- Each step is a delayed queue job (`page-step`, kinds `notify` and `timeout`) with a deterministic job id (no colons: BullMQ refuses them). Jobs re-read the page; every transition is a status-guarded `UPDATE`, so two pods never both win. The minutely `page-sweep` job re-arms the timeout of an open page whose job was lost.
- The notification of a level is sent first, with the idempotency key `oncall.page:<page>:<cycle>:<level>`, then the page moves. A retry never sends twice.
- `on-call-check` (every minute) and every schedule edit compare who is on call with a stored baseline by compare-and-set and emit `oncall.on-call.changed` once per change.

### Delivery

Pages go through the platform's `notifyUsers` with `urgency: "page"` (see [Page urgency](/checkstack/developer-guide/backend/notifications/page-urgency/)), the acknowledge action `oncall.acknowledge-page` and the level's `callFlowId`. The result lists the delivery per channel, which becomes the timeline.

### Dependency directions

- `problems` (platform) owns the generic `responderUserId` and `setProblemResponder`; oncall calls it. Problems knows nothing of on-call.
- `triage` (platform) emits `triageHooks.systemAcknowledged`; oncall subscribes and acknowledges the system's open pages. Oncall acknowledges Home back through the acknowledging user's own client.
- Oncall subscribes to `problemHooks.opened` and `closed`.

### Authorization

`listPages` and `getPage` return only pages of systems the caller can read. `pageSystem`, `acknowledgePage` and `resolvePage` are gated by `oncall.page.operate` plus read on the page's system (`parent`), and the handler checks that the page belongs to that system. Writes that refer to a schedule, policy or team are checked in the handler (`attach-access.ts`) and pinned by `attach-access.test.ts` and `router-pages.test.ts`.

**A person you page may acknowledge THAT page.** `acknowledgeNotifiedPage` needs no rule: the handler allows a user who has a `notified` timeline entry on the page (`canAcknowledgeNotified` in `page-access.ts`, pinned by `notified-ack.test.ts`). It grants nothing else: no other page, no resolve, no read of other pages. The chat Acknowledge button and a key press in a call try it first and fall back to `acknowledgePage`. `Page.notifiedMe` tells the UI to show the button.

**Policy targets.** Naming a schedule, team or person in a policy needs read access to it. A person target follows the user directory boundary of `auth.searchUsers` (`canTargetUser`): a service, a holder of the users read or manage or team manage rule, a manager of any team, or the caller themselves. `createPolicy`, `updatePolicy` and `previewPolicyWarnings` also report the people the policy reaches (person targets and the participants of native schedules) who lack `oncall.page.operate`: they are paged and may acknowledge their own pages, but not from Home triage and cannot resolve. A person is not warned about when they can operate pages either through the global rule or through a team grant at the operate level (Responder or higher) on a system the policy is attached to (`computePolicyWarnings`). The attached systems come from the policy's attachments (`attachedSystemIdsOf`): a system attachment is that system, a group attachment its member systems, a team attachment the systems the team owns or edits. The check is `auth.listAccessibleObjectIds` with action `operate` over those systems, so a Responder grant on an unrelated system does not silence the warning. A policy attached to nothing yet (a new policy) falls back to `auth.hasAnyTypeGrant` on any system. `previewPolicyWarnings` takes the optional `policyId` of the policy being edited so the preview uses its attachments. `policy-warnings.test.ts` pins the global holder, a team Responder on an attached system, a Responder on an unrelated system only (warned), neither, and a native schedule participant.

### Automations

Hook-backed triggers `on_call_changed`, `page_opened`, `page_acknowledged`, `page_declined`, `page_escalated`, `page_expired` and the actions `page_system` and `assign_problem` are registered through the automation extension points.

### Answers given in a phone call

A call is a notification delivery, so `voice-backend` knows nothing about pages. It reports a finished call on `voice.call.finished` with the notification id and the outcome of the end card the call reached (`acknowledge`, `escalate`, `decline`, `timeout`, `hangup`). Oncall subscribes (work-queue, once per cluster) and calls `PagingService.handleCallFinished`:

1. The `notified` page event carries the platform `notification_id`, which maps the call to the page, level, pass and person. Anything else is ignored, as is a call of a page that is no longer `open` (an answer after an acknowledgement does nothing). Only `decline` and `escalate` are handled here; `acknowledge` goes through the acknowledge handle.
2. A `declined` or `escalate_requested` event is recorded. The unique index on `(notification_id, type)` makes a redelivered outcome a no-op, and `oncall.page.declined` fires only for the first. `decline` stops here: the level's timer decides.
3. `escalate` claims the page with `claimEarlyEscalation`: ONE conditional UPDATE that brings the timer to now for the exact `(level, cycle)` the caller saw and `next_escalation_at > now`. Of any number of racing presses (on any pods) and the timer itself exactly one gets the row; it then runs the same `moveOn` a timeout runs, so the last level repeats the chain or expires exactly like a timeout, and people still reached at the earlier level can still acknowledge (acknowledging needs no position). If the winner dies after the claim, the timer is overdue and the sweep escalates. The move is recorded as `escalated` (or `expired`) with the detail `requested` and the person who asked, and `oncall.page.escalated` carries `reason: "requested"` (`"timeout"` otherwise).

`paging-service.test.ts` pins Escalate (earlier level still able to acknowledge, last level with and without a repeat, simultaneous presses, a stale press, a redelivery), Decline (recorded only) and answers after an acknowledgement; `paging.it.test.ts` pins the claim on real Postgres.

### Alert hand-off

`createAlert` and `resolveAlert` of a provider that declares `capabilities.alerts` are called by `alert-handoff.ts` when the attachment names a secret (`attachments.external_service_secret`). The alert carries the page's `severity`, a link back to the page (when `BASE_URL` is set), and the attachment's optional `externalPriority` and `externalEscalationTarget`. The key is resolved through the secrets platform at call time and never stored or logged. A hand-off that fails never fails the page, but the failure is put on the page timeline (`sync_failed`, without the provider's error text, which may echo the key). The alert is closed when the page is acknowledged, resolved (also by its problem or incident resolving) or expires.

Naming a secret is USING it, so `setSystemAttachment`, `setGroupAttachment` and `setTeamAttachment` apply the secrets platform's reference rule (`decideServiceSecret`): a service, a holder of the global schedule manage rule, or a holder of `secrets.secret-reference.operate` may, and only for a secret inside their secrets read scope that exists. A team grant on the schedule or system is not enough, so a team manager cannot send an arbitrary platform secret to an external API. Keeping the stored secret and clearing it are always allowed. Only a schedule whose provider can raise alerts takes a secret, which pins the key to that provider's connection. `listUsableServiceSecrets` returns exactly the names a save would accept (the editor's picker), and `Attachment.hasServiceSecret` shows that a hand-off is on without exposing the name. `service-secret-access.test.ts` pins every principal kind and the regression.

### Incidents

Oncall subscribes to `incidentHooks.resolved` and `incidentHooks.deleted` (domain to domain, so oncall imports `incident-common`, never the reverse). An incident that resolves or is deleted resolves the active pages raised for it (`pages.incident_id`).

### Editing a mirrored schedule

`updateSchedule` accepts `providerId`, `providerConfigRef` and `externalScheduleId` to move a mirrored schedule to another connection, schedule or external provider. It never switches between built-in and mirrored (`providerChangeIssue`); the shifts cache key includes `updatedAt`, so an edit is never answered from the old provider's cache.

## The PagingSyncProvider extension point

A paging-sync provider mirrors the page lifecycle to an external incident system (PagerDuty, Opsgenie style) and takes acknowledgements and resolutions back. It is separate from the schedule provider: a schedule provider reads WHO is on call, a paging-sync provider reports WHAT happened to a page. See [Writing a paging-sync provider](/checkstack/developer-guide/backend/oncall-paging-sync-providers/) for the contract, the delivery guarantees and the inbound callbacks.

```ts
import { pagingSyncProviderExtensionPoint } from "@checkstack/oncall-backend-api";

env.getExtensionPoint(pagingSyncProviderExtensionPoint).register(pagerDutyProvider);
```

Which provider and connection receive pages is configured as paging-sync targets (`paging_sync_targets`, procedures `listPagingSyncTargets`, `createPagingSyncTarget`, ...), an instance-wide setting that needs the global policy manage rule. Every page is mirrored to every enabled target.

### State and scale

Everything is durable and cluster-safe:

| Table | Holds |
| --- | --- |
| `paging_sync_targets` | Provider (qualified id), connection reference, optional external service, enabled flag |
| `page_external_links` | Where a page lives in the external system: one row per page and target, with the external id and URL (written by the first successful sync) |
| `page_sync_outbox` | One row per lifecycle event and target, ordered by `seq`, with `status`, `attempts`, `last_error` and a `lease_until` claim |

The paging engine writes the outbox row when a page opens, escalates, is acknowledged, resolved or expires, and enqueues a `page-sync` queue job per row. A job drains the rows of one page and target in order; the lease means two pods never deliver the same row at once, and a worker that crashed mid-delivery loses its lease after two minutes. A `page-sync-sweep` job re-enqueues rows whose queue job was lost. A throwing provider is retried (the queue retries, the sweep covers the rest) up to 8 attempts per event; each failure is on the row and on the page timeline as `sync_failed`, and after the last attempt the event is marked `failed` and later events are still delivered. The page detail lists each target with its link and whether delivery is `synced`, `pending` or `failed`.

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

The domain hook `oncall.on-call.changed` (the old id `oncall.on-call-changed` is still drained) fires when who is on call for a schedule changes.

## Hook payloads and new values

`oncall.page.opened` carries `source` as an open string (`problem`, `manual` or `automation` today). A later release may add a value, and a queued delivery written by a newer release must still parse on an older pod, so a subscriber MUST ignore a value it does not know. The same rule applies to the `via` of an acknowledgement and to the event type a paging-sync provider receives.

## Not here yet

A PagerDuty provider ships as its own plugin once it can be smoke tested against a real account. A level's `callFlowId` is a plain string reference; the voice platform owns call flows.
