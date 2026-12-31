---
title: "Notification delivery attempts"
description: "How the platform records and repeats channel deliveries, and what your channel's send() should return so an admin can act on a failure."
---

Every call to a channel's `send()` is recorded as one row, so an admin sees a dead webhook or a wrong token without reading logs. Open **Settings > Organization > Notification routing > Deliveries**.

## What your channel should return

| `send()` does | Recorded as | Then |
| --- | --- | --- |
| returns `{ ok: true }` | `success` | done |
| returns `{ ok: false, error, failure: "retryable" }` | `failure` with your `error` | sent again after 15 seconds, one minute and five minutes |
| returns `{ ok: false, error, failure: "permanent" }` | `failure` with your `error` | not sent again |
| returns `{ ok: false, error, failure: "recipient-gone" }` | `failure` with your `error` | not sent again |
| does not answer within 75 seconds | `failure` | treated as `retryable` |
| throws, or names no `failure` | `failure` with the message | treated as `retryable` |

Give your own requests a shorter timeout (10 to 15 seconds): the 75 seconds are only a backstop, and the first escalation level of a page waits for its sends.

Write `error` as a sentence an admin can act on, and never include a token or a full webhook URL.

```ts
async send({ contact, notification, strategyConfig }) {
  const response = await callChatApi({ contact, notification, strategyConfig });
  if (response.ok) return { ok: true };
  if (response.status === 429) {
    return {
      ok: false,
      failure: "retryable",
      retryAfterMs: response.retryAfterMs,
      error: "The service is rate limiting this workspace.",
    };
  }
  return {
    ok: false,
    failure: response.status === 401 ? "permanent" : "retryable",
    error: `The service answered ${response.status}.`,
  };
}
```

`postJson` from `@checkstack/notification-backend-api` maps HTTP answers to these kinds for you.

## How a retry works

- Each retry is a queue job, so it survives a restart and runs on any server.
- `retryAfterMs` makes the platform wait at least that long. A channel that asks for more than an hour is not waited for.
- The person's channel is resolved again before each send. A channel that was turned off, removed or lost its address in the meantime gets nothing.
- A message that a newer one of the same thread has overtaken is dropped, so "down" never arrives after "recovered".
- Each send writes its own row. The `notification.delivery.failed` event carries `willRetry: true` while another send follows; an automation that should react to the final failure filters on it.
- Held digests are repeated by the digest job instead, see [Digests](/checkstack/developer-guide/backend/notifications/digests-threads-interactions/).

## What survives a restart

`notifyFollowers` and `notifyUsers` store who still has to be messaged (`notification_fan_outs`) in the same transaction as the in-app rows, before the first message goes out. A server that stops in the middle leaves the rest behind:

- `fan-out-resume` runs every minute, takes over sends whose server stopped renewing them for three minutes and finishes them. Channels that already have a delivery row are not sent to again.
- A call that is repeated with the same `idempotencyKey` finishes the open sends itself and returns the same notifications with their deliveries.
- A message nobody could send is given up after five tries, or when it is too old to help: 15 minutes for a page, one hour for anything else.
- The people of one notification, and the channels of one person, are messaged side by side, so one slow channel does not hold up the others.

The one window that stays open is a server that stops after a channel accepted the message and before the delivery row was written: that message can arrive twice.

## Reading attempts

`notification.getDeliveryAttempts` lists the rows newest first. It needs the `notification.notification.manage` access rule.

```ts
const { items, total, statusCounts } = await client.getDeliveryAttempts({
  strategyQualifiedId: "notification-slack.slack",
  status: "failure",
  from: new Date("2026-01-01T00:00:00Z"),
  limit: 50,
});
```

All filters (`notificationId`, `strategyQualifiedId`, `status`, `from`, `to`) are optional and combine with AND. They are applied in the database, so `total` and `statusCounts` cover every page. A row holds `status`, `errorMessage` and `durationMs`, which measures `send()` only. Rows leave with the notification they belong to.
