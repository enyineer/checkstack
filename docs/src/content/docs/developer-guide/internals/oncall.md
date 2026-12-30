---
title: "On-call internals"
description: "How on-call stores schedules and pages: tables, the paging state machine, authorization, phone answers and the sync outbox."
---

This page is for people who change the on-call plugin. To use it from a plugin, read [On-call](/checkstack/developer-guide/backend/oncall/).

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

## My tasks

The "You are on call for X" task on Home comes from `createOnCallTaskSource`, registered by `oncall-backend` through `triageTaskSourceExtensionPoint`, not from the catalog. It resolves the schedules the user takes part in, finds the systems whose effective attachment (system, group, owning team) is one of them, and keeps the systems the user may read. Native schedules are found with an indexed lookup on participants and overrides; external schedules go through the shared cache.

## Migration

The first migration turns system contacts labeled "on call" into native schedules, one-level policies and system attachments (see [On-call](/checkstack/user-guide/concepts/on-call/)). Ids are derived from the system id, so a re-run converges. The source contacts are not touched. The migration reads the `plugin_catalog` schema and guards on `to_regclass`, so a fresh install is a no-op; oncall declares a catalog client, which orders its chain after catalog's. `oncall-migration.it.test.ts` runs it against the real catalog migrations on a populated database.

## Paging

Pages, their timeline and the engine live in `oncall-backend` (`paging-service.ts`, `page-store.ts`, `jobs.ts`). The decisions are pure and live in `oncall-common/src/paging.ts`.

### State machine

`planOpen`, `planFrom` and `transition` take a state `{ status, level, cycle }`, a chain (levels with users, timeout, `callFlowId`; `repeatCount`) and an event, and return what to do. Levels that reach nobody are skipped without waiting (`planCatchUp` goes back to a level whose schedule could not be read before the page ends, and holds the page while that is the only one left), a timer for a position the page left is a `noop`, and an acknowledge, resolve or timeout of a closed page is a `noop`. The backend reads the chain fresh at every step, so an edited policy or a deleted user applies at the next step.

```ts
const result = transition({
  state: { status: "open", level: 0, cycle: 0 },
  chain,
  event: { type: "timeout", level: 0, cycle: 0 },
});
```

### State and scale

- A page, its events and the "on call changed" baseline are Postgres rows. A partial unique index on `dedupe_key` (`system:problem`) keeps one active page per system and problem, a second one on the problem's `episode` keeps one page per time the problem starts.
- A step that reached nobody outside the app (`reachedNobodyOutside`: every delivery except the in-app one failed for good) waits at most 2 minutes when another level follows, and also before a new pass when its people have no channel at all. A delivery with `pending: true` is still on its way, so the level keeps its time; the final step always does.
- Each step is a delayed queue job (`page-step`, kinds `notify` and `timeout`) with a deterministic job id (no colons: BullMQ refuses them). Jobs re-read the page; every transition is a status-guarded `UPDATE`, so two pods never both win. The minutely `page-sweep` job re-arms the timeout of an open page whose job was lost, and the first step of an open page nobody was alerted for (it has no timer).
- A status change, its timeline entries, its hook and its page sync rows are written in ONE transaction (`onWritten` of the store): either all of it happens or the step fails and is retried.
- `page-problem-check` (every minute) compares pages with the problems there are (`problems.listActiveProblems`): it resolves pages whose problem is over and opens the page of a problem of the last 24 hours that has none and that the policy alerts for (a problem that rose to the minimum counts from that rise). The hooks do both at once; the job covers a lost or failed event. A failed read changes nothing.
- The notification of a level is sent first, with the idempotency key `oncall.page:<page>:<cycle>:<level>`, then the page moves. A retry never sends twice. The notification ids are derived from that key and the person, and the `notified` entries are stored before anything is sent, so somebody who answers while others are still being reached is known.
- `on-call-check` (every minute) and every schedule edit compare who is on call with a stored baseline by compare-and-set and emit `oncall.on-call.changed` once per change.

### Delivery

Pages go through the platform's `notifyUsers` with `urgency: "page"` (see [Page urgency](/checkstack/developer-guide/backend/notifications/page-urgency/)), the acknowledge action `oncall.acknowledge-page` and the level's `callFlowId`. The result lists the delivery per channel, which becomes the timeline.

### Dependency directions

- `problems` (platform) owns the generic `responderUserId` and `setProblemResponder`; oncall calls it. Problems knows nothing of on-call.
- `triage` (platform) emits `triageHooks.systemAcknowledged`; oncall subscribes and acknowledges the system's pages that were open at that time and that the user may answer (the operate rule or a Responder grant on the system, or notified of that page). It ignores `source: "alert"`: answering one page never answers another. Oncall acknowledges Home back through the acknowledging user's own client.
- Oncall subscribes to `problemHooks.opened`, `problemHooks.flapping` (came back after it closed), `problemHooks.unmuted`, `problemHooks.escalated` and `problemHooks.resolved`.
- Which problems a policy alerts for (`minSeverity`, `problemKindIds`) is ONE pure function, `decideProblemAlert` in `@checkstack/oncall-common`. `PagingService.openPage` applies it for every automatic opening (the gate), after it looked for an open page of the problem, so an open page is never closed by the filter. The minutely check asks the same function to avoid pointless attempts. Manual and automation pages pass no problem and are never filtered. The problem page uses the function too, to say why nobody was alerted (`ProblemNoticeSlot`).
- `listActiveProblems` also returns `kindId`, `escalatedAt` (the last rise in severity) and `takenAt` (when a person last made somebody the responder). A responder set by a plugin, on-call included, does not count as taken. The minutely check leaves a taken problem alone unless it escalated afterwards.

### Authorization

`listPages` and `getPage` return only pages of systems the caller can read. `pageSystem`, `acknowledgePage` and `resolvePage` are gated by `oncall.page.operate` plus read on the page's system (`parent`), and the handler checks that the page belongs to that system. Writes that refer to a schedule, policy or team are checked in the handler (`attach-access.ts`) and pinned by `attach-access.test.ts` and `router-pages.test.ts`.

**A person you page may acknowledge THAT page.** `acknowledgeNotifiedPage` needs no rule: the handler allows a user who has a `notified` timeline entry on the page (`canAcknowledgeNotified` in `page-access.ts`, pinned by `notified-ack.test.ts`). It grants nothing else: no other page, no resolve, no read of other pages. The chat Acknowledge button and a key press in a call try it first and fall back to `acknowledgePage`. `Page.notifiedMe` tells the UI to show the button.

**Policy targets.** Naming a schedule, team or person in a policy needs read access to it. A person target follows the user directory boundary of `auth.searchUsers` (`canTargetUser`): a service, a holder of the users read or manage or team manage rule, a manager of any team, or the caller themselves. `createPolicy`, `updatePolicy` and `previewPolicyWarnings` also report the people the policy reaches (person targets and the participants of native schedules) who lack `oncall.page.operate`: they are paged and may acknowledge their own pages, but no others, and cannot resolve. A person is not warned about when they can operate pages either through the global rule or through a team grant at the operate level (Responder or higher) on a system the policy is attached to (`computePolicyWarnings`). The attached systems come from the policy's attachments (`attachedSystemIdsOf`): a system attachment is that system, a group attachment its member systems, a team attachment the systems the team owns or edits. The check is `auth.listAccessibleObjectIds` with action `operate` over those systems, so a Responder grant on an unrelated system does not silence the warning. A policy attached to nothing yet (a new policy) falls back to `auth.hasAnyTypeGrant` on any system. `previewPolicyWarnings` takes the optional `policyId` of the policy being edited so the preview uses its attachments. `policy-warnings.test.ts` pins the global holder, a team Responder on an attached system, a Responder on an unrelated system only (warned), neither, and a native schedule participant.

### Answers given in a phone call

A call is a notification delivery, so `voice-backend` knows nothing about pages. It reports a finished call on `voice.call.finished` with the notification id, how the call ended, and the outcome of the end card it reached (`acknowledge`, `escalate`, `decline`, `timeout`, `hangup`). Oncall subscribes (work-queue, once per cluster) and calls `PagingService.handleCallFinished`:

1. The `notified` page event carries the platform `notification_id`, which maps the call to the page, level, pass and person. Any other call is ignored.
2. How the call went is recorded as `delivered` (somebody picked up) or `delivery_failed` with the reason, also on a page that was closed meanwhile. A call that is placed again (`willRetry`) records nothing yet.
3. An answer given after the page is no longer `open` does nothing. Only `decline` and `escalate` are handled here; `acknowledge` goes through the acknowledge handle.
4. A `declined` or `escalate_requested` event is recorded. The unique index on `(notification_id, type)` makes a redelivered outcome a no-op, and `oncall.page.declined` fires only for the first. `decline` stops here: the level's timer decides.
5. An `escalate` that arrives before the page has entered the level (others are still being reached) is recorded and delivered again later. Then it claims the page with `claimEarlyEscalation`: ONE conditional UPDATE that brings the timer to now for the exact `(level, cycle)` the caller saw and `next_escalation_at > now`. Of any number of racing presses (on any pods) and the timer itself exactly one gets the row; it then runs the same `moveOn` a timeout runs, so the last level repeats the chain or expires exactly like a timeout, and people still reached at the earlier level can still acknowledge (acknowledging needs no position). If the winner dies after the claim, the timer is overdue and the sweep escalates. The move is recorded as `escalated` (or `expired`) with the detail `requested` and the person who asked, and `oncall.page.escalated` carries `reason: "requested"` (`"timeout"` otherwise).

`paging-service.test.ts` pins Escalate (earlier level still able to acknowledge, last level with and without a repeat, simultaneous presses, a stale press, a redelivery), Decline (recorded only) and answers after an acknowledgement; `paging.it.test.ts` pins the claim on real Postgres.

The page notification carries the `teamId` of the team that owns the system, so a call without a flow of its own uses that team's default. `createAcknowledgePageAction` answers `isStillNeeded` from the page, so a call that is still waiting is not placed for a page somebody acknowledged.

### Alert hand-off

`createAlert` and `resolveAlert` of a provider that declares `capabilities.alerts` are called by `alert-handoff.ts` when the attachment names a secret (`attachments.external_service_secret`). The alert carries the page's `severity`, a link back to the page (when `BASE_URL` is set), and the attachment's optional `externalPriority` and `externalEscalationTarget`. The key is resolved through the secrets platform at call time and never stored or logged. The page row says what is due (`handoff_due_at`), and a `page-handoff` job does one attempt under a lease, outside the page steps, so a slow tool never delays the people on call. `handoff_target` stores where the alert goes before it is raised, so it is closed there also after the attachment changed, or when raising it never got an answer (closed by the page id). A failed attempt is repeated with growing pauses, up to `HANDOFF_MAX_ATTEMPTS`; the first and the last failure are put on the page timeline (`sync_failed`, without the provider's error text, which may echo the key). The alert is closed when the page is acknowledged, resolved (also by its problem or incident resolving) or expires. The pages of a deleted system are resolved and hidden, and removed once the other tool confirmed the close (or after a day).

Naming a secret is USING it, so `setSystemAttachment`, `setGroupAttachment` and `setTeamAttachment` apply the secrets platform's reference rule (`decideServiceSecret`): a service, a holder of the global schedule manage rule, or a holder of `secrets.secret-reference.operate` may, and only for a secret inside their secrets read scope that exists. A team grant on the schedule or system is not enough, so a team manager cannot send an arbitrary platform secret to an external API. Keeping the stored secret and clearing it are always allowed. Only a schedule whose provider can raise alerts takes a secret, which pins the key to that provider's connection. `listUsableServiceSecrets` returns exactly the names a save would accept (the editor's picker), and `Attachment.hasServiceSecret` shows that a hand-off is on without exposing the name. `service-secret-access.test.ts` pins every principal kind and the regression.

### Incidents

Oncall subscribes to `incidentHooks.resolved` and `incidentHooks.deleted` (domain to domain, so oncall imports `incident-common`, never the reverse). An incident that resolves or is deleted resolves the active pages raised for it (`pages.incident_id`).

### Editing a mirrored schedule

`updateSchedule` accepts `providerId`, `providerConfigRef` and `externalScheduleId` to move a mirrored schedule to another connection, schedule or external provider. It never switches between built-in and mirrored (`providerChangeIssue`); the shifts cache key includes `updatedAt`, so an edit is never answered from the old provider's cache.

## Page sync: state and scale

Everything is durable and cluster-safe:

| Table | Holds |
| --- | --- |
| `paging_sync_targets` | Provider (qualified id), connection reference, optional external service, enabled flag |
| `page_external_links` | Where a page lives in the external system: one row per page and target, with the external id and URL (written by the first successful sync) |
| `page_sync_outbox` | One row per lifecycle event and target, ordered by `seq`, with `status`, `attempts`, `last_error` and a `lease_until` claim |

The paging engine writes the outbox row in the transaction of the change when a page opens, escalates, is acknowledged, resolved or expires, and enqueues a `page-sync` queue job per row. A job drains the rows of one page and target in order; the lease means two pods never deliver the same row at once, and a worker that crashed mid-delivery loses its lease after two minutes. A `page-sync-sweep` job re-enqueues rows whose queue job was lost. A throwing provider is retried (the queue retries, the sweep covers the rest) up to 8 attempts per event; each failure is on the row and on the page timeline as `sync_failed`, and after the last attempt the event is marked `failed` and later events are still delivered. The page detail lists each target with its link and whether delivery is `synced`, `pending` or `failed`.
