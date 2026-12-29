---
title: "Maintenance hooks and lifecycle"
description: "The events the maintenance plugin emits: resource lifecycle, window started and ended hooks, and the automation triggers built on them."
---

The maintenance plugin announces every committed write of a maintenance window, and the two moments that matter operationally: the window going in progress and the window ending. This page is the contract for those events, how they stay once-per-cluster, and the automation triggers that ride them.

## Resource lifecycle

Every write path announces `core.resource.created|updated|deleted` for `maintenanceResourceTypes.maintenance` (from `@checkstack/maintenance-common`) with the window id, never the record. The router, the automation actions, the AI tools and the status-transition job all write through `MaintenanceService`, which records each event (outbox hooks) through the write's own transaction, so it commits or rolls back with the write; the `maintenance.window.started|ended` event of a status flip is recorded in that same transaction.

| Write | Event | `changedFields` |
| --- | --- | --- |
| create | `created` | none |
| edit title, description, schedule, systems, suppression | `updated` | the fields sent (plus `updates` and `status` when the new times put the window back to `scheduled`) |
| add, edit or delete a timeline update | `updated` | `updates` (plus `status` when the header status changed) |
| add, edit or remove a link | `updated` | `links` |
| close (single or bulk) | `updated` | `updates` (plus `status` when it changed) |
| a catalog system is deleted and dropped from the window | `updated` | `systemIds` |
| delete (single or bulk) | `deleted` | none |

Nothing is emitted for a failed write, an empty edit, or the delete of a window that does not exist.

## Window hooks

```ts
import { maintenanceHooks } from "@checkstack/maintenance-common";

// maintenance.window.started (version 1)
// maintenance.window.ended   (version 1)
const payload = {
  maintenanceId: "uuid",
  systemIds: ["uuid"],
  startAt: "2026-07-01T22:00:00.000Z", // the scheduled bounds
  endAt: "2026-07-01T23:00:00.000Z",
  status: "in_progress", // the stored status after the transition
  // ended only:
  endedEarly: false,
};
```

| Hook | Fires when |
| --- | --- |
| `maintenance.window.started` | the window goes `in_progress` from any other status: its scheduled start (the per-minute status-transition job), or a person starting it |
| `maintenance.window.ended` | a scheduled or running window becomes `completed` (its scheduled end, a manual or bulk close, or a status update), or a running window is `cancelled` or moved to a later start (`status` is then `scheduled`, `startAt` and `endAt` are the times it ran under). `endedEarly` is true when this happens before `endAt` |

Canceling a window that never started, and any change that leaves the status where it was, announces nothing.

### Once per cluster

The emitter is the code that flips the stored status. It locks the window row (`SELECT ... FOR UPDATE`), reads the previous status, writes the new one and announces only if the status really changed. A retried job run, a second pod or a repeated manual action reads the already flipped status and emits nothing, so each transition fires exactly once however many pods run the job.

### Rescheduled windows

When new times put a window back to `scheduled`, `maintenances.rescheduled_at` records the moment. Editing or deleting a timeline entry re-derives the stored status from the latest status entry since then, and from `scheduled` when there is none. An entry that was recorded after the reschedule still counts when its time is corrected to an earlier moment. The status-transition job checks again under the row lock that a window it found due has not changed since, so it never starts a window that was moved in the meantime. It dates its entry and the hook's `occurredAt` at the planned time, but never before the reschedule or the latest status entry, so the timeline of a running window always ends with its start.

## Automation triggers

Both hooks are registered as hook-backed automation triggers:

| Trigger | Hook | Context key |
| --- | --- | --- |
| `maintenance.window_started` | `maintenance.window.started` | `maintenanceId` |
| `maintenance.window_ended` | `maintenance.window.ended` | `maintenanceId` |

`systemIds` is marked as a system reference, so a run gets the covered systems as its subject. The entity-driven triggers `maintenance.created` and `maintenance.updated` report record changes, and the outcomes "Maintenance starts" and "Maintenance ends" are the target-based, no-code view of the same moments. Use the window triggers when you need the raw event with its payload.

```ts
env.getExtensionPoint(automationTriggerExtensionPoint).register(maintenanceWindowStartedTrigger);
```

## Subscribing

```ts
onHook({
  hook: maintenanceHooks.windowEnded,
  listener: async ({ maintenanceId, endedEarly }) => {
    // re-read the window through the maintenance API with your own access
  },
  options: { mode: "work-queue", workerGroup: "my-plugin-window-ended", staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS },
});
```

## Test a subscriber

```ts
import { maintenanceHooks } from "@checkstack/maintenance-common";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.boot();
await t.fireHook({
  hook: maintenanceHooks.windowEnded,
  payload: {
    maintenanceId: "maintenance-1",
    systemIds: ["system-1"],
    startAt: "2026-07-01T22:00:00.000Z",
    endAt: "2026-07-01T23:00:00.000Z",
    status: "completed",
    endedEarly: false,
  },
});
```

`fireHook` runs the listeners your plugin subscribed with `onHook`. See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).
