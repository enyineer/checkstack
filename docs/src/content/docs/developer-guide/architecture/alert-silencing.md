---
title: "Alert silencing"
description: "How the suppressNotifications flag on incidents and maintenances silences problems through mute sources, the per-problem rules and what it does not cover."
---

Checkstack lets operators silence notifications for systems that already have a known disruption, so on-call channels are not flooded with redundant alerts. An incident or a maintenance window with **Suppress notifications** is a **mute source** of the [problems platform](/checkstack/developer-guide/backend/problems/): it silences problems, per problem and for their whole life, instead of filtering each message on its own.

> [!NOTE]
> Looking for the operator-facing version? See [Silence alerts](/checkstack/user-guide/guides/silence-alerts/).

## The contract

The rule is "you hear the end of what you heard the start of":

| Situation | Messages |
| --- | --- |
| A problem opens while a suppressing record covers its system, closes during it | none, ever |
| It opens while muted, flaps for hours, and is still open when the record ends | one `still-open` |
| It was announced before the record, gets worse and recovers during it | the escalation is silent, `recovered` is sent |
| It was announced before the record, gets worse during it and is still worse when the record ends | one `escalated`, when the record ends |
| It closes while muted | none; it still shows on the incident it was silenced by |
| Another suppressing record still covers it when the first ends | none until the last one ends |

A record covers a system while it is **active** and has `suppressNotifications = true`:

- **Incidents** are active while `status != "resolved"`. Mute kind `incident.suppression`, answered by `IncidentService.findSuppressingIncident`.
- **Maintenances** are active while `status == "in_progress"`. Mute kind `maintenance.window`, answered by `MaintenanceService.findSuppressingMaintenance`.

Both answer from their own Postgres tables, so every pod gives the same answer. Problems without a system (a satellite, a queue) are never muted by either.

The stored `suppress_notifications` columns are the only source of truth; nothing was copied or migrated when silencing moved to the problems platform, so every existing flag keeps working.

## When a mute is asked again

A mute source is asked when a problem opens. It is asked again, and a problem it no longer covers sends one `still-open`:

- **Incidents**: on every incident change (resolved, suppression switched off, a system removed, deleted), from the API and from automations. incident-backend subscribes to the four `incidentHooks` (`created`, `updated`, `resolved`, `deleted`) in `work-queue` mode, one worker group per hook, and calls `mute.ended({ muteId: incidentId })`.
- **Maintenances**: after every `MAINTENANCE_UPDATED` broadcast (router writes, the scheduled start and complete transitions, automation writes). The broadcast is sent after the write committed; `withMuteEnded` in `core/maintenance-backend/src/problems.ts` calls `mute.ended({ muteId: maintenanceId })`. A failure there never fails the write.
- **Always**: the problems sweep asks again about every muted open problem every minute, so a missed call still ends in one `still-open`.

```ts
// core/incident-backend/src/index.ts (afterPluginsReady)
for (const [event, hook] of Object.entries(incidentHooks)) {
  await eventBus.subscribe({
    hook,
    listener: async ({ incidentId }) => {
      await initResult.incidentMute.ended({ muteId: incidentId });
    },
    options: { mode: "work-queue", workerGroup: `incident-problem-mutes-${event}`, staleAfterSeconds: "never" },
  });
}
```

## Silenced problems on the incident

The incident mute source declares the `incident.incident` link type, so every problem it silences is linked to the incident in the same transaction. The incident page lists it under **Linked problems** (to readers of the problem only) and its lifecycle lands on the incident timeline as INTERNAL updates, once per event (keyed by the outbox idempotency key in `incident_updates.source_key`). Internal updates never notify followers and never reach status pages.

## Other read sites

Dependency cascade notifications ([`core/dependency-backend/src/notifications.ts`](https://github.com/enyineer/checkstack/blob/main/core/dependency-backend/src/notifications.ts)) still ask `hasActiveMaintenanceWithSuppression` / `hasActiveIncidentWithSuppression` for the upstream system before sending a cascade. If that lookup fails, they log a warning and send.

## What silencing does NOT cover

- **The record's own timeline.** Incident and maintenance lifecycle notifications (created, status changed, resolved) are always sent.
- **Direct notification dispatch from other plugins** that call `notificationClient.notifyFollowers(...)` outside the problems platform.
- **Manual or ad-hoc notifications** (test notifications, integration webhooks).
- **Systems not attached to the record.** Silencing is per system.

A user's own **Mute** (from the Follow menu) is a different mechanism: it is part of follow resolution in `notifyFollowers`, applies to that user only, and blocks every alert about the muted thing. See [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/).

## Guards

- `core/incident-backend/src/problem-suppression.it.test.ts`: one test per row of the table above for incidents, including a check flapping for four hours that sends nothing and then exactly one `still-open`, suppression switched off, a system removed, two overlapping incidents and a deleted incident (through the sweep).
- `core/maintenance-backend/src/problem-suppression.it.test.ts`: the same for maintenance windows, through the real broadcast wrapper.
- `core/problems-backend/src/mutes.it.test.ts`: the platform side (links, hand-over, sweep, a failing source).
