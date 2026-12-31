---
title: "Page urgency and notifyUsers"
description: "Send a page that bypasses quiet hours and digests: the notifyUsers procedure, call flow ids and the guards that keep pages from being held."
---

A page is a notification that must reach one person now and needs an acknowledgement, for example an on-call alert. The platform marks it with `urgency: "page"` on the notification payload. Quiet hours, hourly and daily digests and the recipient's own critical-bypass setting never hold a page.

## The payload fields

`NotificationPayload` (in `@checkstack/notification-backend-api`) carries two optional fields for this:

```ts
interface NotificationPayload {
  // ...title, body, importance, interactive, ...
  /** "page": never held for quiet hours or a digest. Default "normal". */
  urgency?: "normal" | "page";
  /** Opaque call flow id; the voice channel plays that flow. */
  callFlowId?: string;
}
```

A strategy may use `urgency` to pick a more intrusive route, and declares that with `capabilities.urgentPage: true` (the voice channel does). `callFlowId` is opaque to the platform: the voice platform owns call flows, notification only passes the string through.

## Sending a page: notifyUsers

`notifyUsers` is a service-only procedure of the notification plugin. Reach it with the RPC client of `NotificationApi` in `afterPluginsReady`. The caller (a trusted backend such as on-call) chooses the recipients, so follows, mutes and read access are not consulted. Unknown users are skipped.

```ts
import { createSystemSubject } from "@checkstack/catalog-common";

const { notified } = await notification.notifyUsers({
  userIds: ["u1", "u2"],
  title: "Page: checkout is down",
  body: "Level 1 of the escalation policy",
  urgency: "page",
  subjects: [createSystemSubject({ id: systemId, name: "Checkout" })],
  idempotencyKey: `oncall.page:${pageId}:0:0`,
  acknowledge: { actionId: "oncall.acknowledge-page", params: { pageId, systemId } },
  callFlowId: "flow-1",
});
// notified[i].deliveries: [{ strategyQualifiedId, strategyLabel, success, error? }]
```

- `idempotencyKey` is required. A recipient who already received a notification with this key gets nothing again, so a retried job delivers once. The repeated call finishes what an interrupted one left open and returns the same notifications with what was delivered.
- A page is always stored as `critical`, whatever `importance` says.
- For a page the call returns after every channel was tried. `deliveries` lists the in-app entry (`in-app`) and one row per attempted channel, read back from the delivery-attempt rows. A page that reached nobody outside the app also has a failed entry `outside-the-app`, so the caller can tell that only the inbox holds it. `listUsersWithoutAlertChannel` (service only) answers the same question before anything is sent. With `urgency: "normal"` delivery is fire-and-forget and `deliveries` is empty.
- `acknowledge` works as in `notifyFollowers`: chat buttons and the voice channel resolve the stored handle to the registered acknowledge action.

## Guards

Pages must never end up in the digest store, and no delivery path may forget the urgency. Three tests pin this in `core/notification-backend`:

- `delivery-schedule.test.ts` runs a matrix over delivery mode, quiet hours, critical bypass, importance and the channel's quiet-hours setting: a page is always sent, a normal notification follows the existing rules.
- `external-delivery.test.ts` sends a page through `sendToUserChannels` under quiet hours with a daily digest and checks it is sent, never held and carries `urgency` and `callFlowId`.
- `page-urgency-guard.test.ts` reads the source: every `decideDelivery(` call passes `urgency`, and the `notifyUsers` engine never touches the digest store.
