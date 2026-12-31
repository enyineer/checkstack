---
title: "Digests, threads and interactive buttons"
description: "How quiet hours and digests, threaded updates and chat acknowledge buttons work, and how a strategy or domain plugin takes part."
---

External delivery has three optional capabilities on top of `strategy.send`: holding notifications for a digest, threading follow-ups under the first message, and interactive buttons that call back into Checkstack. This page describes the contracts and the storage behind them. For the base strategy contract see [Notification strategies](/checkstack/developer-guide/backend/notifications/strategies/).

## Where the state lives

All of it is durable Postgres state in `notification-backend`'s schema, so every pod decides the same way and a restart loses nothing.

| Table | Purpose |
|-------|---------|
| `notification_user_delivery_settings` | One row per user: time zone, quiet-hours window, critical bypass |
| `notification_channel_delivery_prefs` | Per (user, channel): `instant`, `hourly` or `daily`, daily time, respect quiet hours |
| `notification_digest_items` | Held notifications with `release_at`, a claim token and lease, and a delivered marker |
| `notification_thread_messages` | The external message id per (thread key, channel, recipient) |
| `notification_interaction_actions` | Server-side button handles (a UUID that fits Telegram's 64 byte `callback_data`) |
| `notification_channel_identities` | Chat user id to Checkstack user, created by the confirm-link flow |
| `notification_chat_link_claims` | A chat account somebody asked to link from a team channel (15 minutes) |
| `notification_interaction_replays` | Seen signed deliveries, so a replay does nothing |

## Quiet hours and digests

`notifyFollowers` still inserts the in-app rows immediately. For each external channel `decideDelivery` (a pure function in `delivery-schedule.ts`) returns either `send` or `hold` with a `releaseAt`:

- Quiet hours hold non-critical notifications until the window ends, evaluated in the user's IANA time zone.
- `hourly` and `daily` channels hold until the next boundary.
- `critical` importance bypasses both when `criticalBypass` is on.

A hold inserts a `notification_digest_items` row. A recurring job (`notification-digest-flush`, every minute, competing consumers) calls `flushDueDigests`:

```sql
-- claim: one statement, rows locked with FOR UPDATE SKIP LOCKED
UPDATE notification_digest_items SET claimed_at = $now, claim_token = $token
WHERE id IN (SELECT id FROM ... WHERE delivered_at IS NULL AND release_at <= $now
             AND (claimed_at IS NULL OR claimed_at < $now - lease)
             ORDER BY release_at LIMIT $n FOR UPDATE SKIP LOCKED)
RETURNING *;
```

Two pods therefore receive disjoint sets, and settling (`finish`, `releaseForRetry`) only acts on rows still carrying the caller's claim token, so a pod that stalled past the lease cannot settle rows another pod took over. The lease of a digest is renewed right before it is sent, and a pod that lost it sends nothing. One digest is delivered per (user, channel). A failed digest is released with exponential backoff and abandoned after three attempts. The one unavoidable window is a crash between the chat platform accepting the message and `finish`; the lease then makes the items due again.

### Rendering a digest natively

A strategy implements the optional `sendDigest` to render a `NotificationDigest` its own way. Without it the platform sends a plain-text digest through `send`. Declare the capability too: registration fails when a member and its flag disagree.

```ts
capabilities: { digest: true },
sendDigest: async ({ digest, contact, strategyConfig, userConfig, logger }) => {
  // digest.reason: "quiet-hours-ended" | "hourly" | "daily"
  // digest.items: up to 25 payloads, digest.totalCount: all held items
  const rich = toRichDigest({ digest });
  return postToChannel(contact, renderBlocks(rich));
},
```

`toRichDigest` from `@checkstack/notification-backend-api` produces a bounded, http(s)-only model that every built-in renderer uses.

## Threads

A caller opts in by passing `thread: { event }` (`start`, `update` or `resolve`) next to a `collapseKey` on `notifyFollowers`. The platform looks up the stored root for (collapse key, channel, recipient) and puts it on the payload:

```ts
interface NotificationThreadContext {
  event: NotificationThreadEvent; // "start" | "update" | "resolve", more may follow
  root?: { externalId: string; meta?: Record<string, string> };
  /** The collapse key: the same for every message of one thread. */
  key?: string;
}
```

`key` lets a channel that has its own grouping use it directly: Backstage sends it as the notification `scope`, so updates refresh the same inbox entry instead of adding one. The payload also carries `alertType` (the alert type id of a `notifyFollowers` call, for example `health.down`), which a channel can map to its own topic or category.

A strategy that can thread replies to `root`, and on `resolve` marks or edits the original. After a successful send it returns `threadRoot` in its `NotificationDeliveryResult` so the platform stores it. If the original is gone (the API says so), the strategy sends a fresh message and returns the new root. Strategies that cannot thread ignore `thread`; the platform has already ensured an update without a stored root becomes a new root.

Incident and maintenance pass `thread` from their lifecycle: created starts, updated and reopened update, resolved or completed resolves.

## Interactive buttons

A caller passes `acknowledge: { actionId, params }`. The `actionId` names an action a domain plugin registered; `triage-backend` registers `triage.acknowledge` (params: `{ systemIds }`).

```ts
import { Versioned } from "@checkstack/common";
import { notificationAcknowledgeActionExtensionPoint } from "@checkstack/notification-backend-api";

env
  .getExtensionPoint(notificationAcknowledgeActionExtensionPoint)
  .register({
    id: "triage.acknowledge", // must be "<pluginId>.<name>"
    // Stored with the button's handle for up to a week, so it is versioned:
    // a handle minted before an upgrade is migrated, never rejected.
    params: new Versioned({
      version: 1,
      schema: z.object({ systemIds: z.array(z.string()).min(1) }),
    }),
    label: "Acknowledge", // Text
    execute: async ({ params, userId, rpcClient }) => {
      await rpcClient.forPlugin(TriageApi).acknowledgeSystem({ systemId: params.systemIds[0]! });
      return { status: "done", message: "Acknowledged." }; // message is Text
    },
  });
```

For each recipient on a channel whose strategy exposes `interactions` the platform stores a handle row and puts only the handle on the payload (`interactive.acknowledge.actionId`). Params never travel through the chat platform.

### The callback

Chat platforms call `POST /api/notification/interactions/<strategyQualifiedId>`. The handler runs in this order, and the order is the security design:

1. The strategy's `interactions.handle` verifies the platform signature (Slack signing secret and 5 minute skew, Discord Ed25519 public key, Telegram secret token header) and returns either a direct response or a parsed acknowledge request.
2. The signed delivery's `replayKey` is recorded; a repeat replies "already processed" and does nothing.
3. The handle must exist, be unexpired and belong to this channel.
4. The clicker's chat user id is mapped through `notification_channel_identities`. An unmapped clicker gets a private reply with a link (`/settings/notifications?linkChannel=<challengeId>`) and a 6-digit code from [`coreServices.verification`](/checkstack/developer-guide/backend/verification-codes/) (purpose `notification.chat-link`, 15 minutes). The code is bound to the Checkstack user the button was sent to (the handle's recipient): only that user, signed in, can confirm it through `confirmChatLink` with the code, so a link URL forwarded to anyone else is useless. Wrong codes count down and lock the code; a correct one is single use. An identity already linked to another user is refused.
5. The action runs with `rpcClientAsUser({ userId })`.

`rpcClientAsUser` (a core service) mints a short-lived token that carries only the user id. The receiving `authenticate` resolves the user's current roles, access rules and teams through `auth.enrichUserPrincipal` and returns a real `user` principal, never a trusted `service`. The called procedure's own `access` and `instanceAccess` therefore apply, team inheritance included. If the user no longer exists or the lookup fails, the call is unauthenticated.

```ts
const asUser = await rpcClientAsUser({ userId: identity.userId });
await asUser.forPlugin(TriageApi).acknowledgeSystem({ systemId });
```

### Implementing `interactions` in a strategy

```ts
capabilities: { interactions: true }, // registration fails without it
interactions: {
  isEnabled: ({ strategyConfig }) => Boolean(strategyConfig.signingSecret),
  handle: async ({ request, strategyConfig, now }) => {
    if (!verifySignature({ request, secret: strategyConfig.signingSecret, now })) {
      return { kind: "respond", response: { status: 401, body: "invalid signature" } };
    }
    const click = parseClick(request.rawBody);
    return {
      kind: "acknowledge",
      actionId: click.actionId,
      actor: { externalUserId: click.userId, displayName: click.userName },
      replayKey: `myplatform:${click.deliveryId}`,
      reply: (outcome) => ({ status: 200, body: JSON.stringify(toEphemeral(outcome)) }),
    };
  },
},
```

Always verify against `request.rawBody` (the exact bytes), reject stale timestamps, and make `replayKey` unique per signed delivery. A `followUp` on the response is posted asynchronously to an https URL after the SSRF guard.

### Channels that know who answered

A chat button needs the chat account linked to a Checkstack user. A channel that already knows who answers, such as a phone call placed to the recipient, resolves the same handle directly. Declare `interactions` on the strategy so the platform mints a handle (`notification.interactive.acknowledge.actionId`), then call the service when the person acknowledges:

```ts
import { directAcknowledgeServiceRef } from "@checkstack/notification-backend-api";

const outcome = await directAcknowledge.acknowledge({
  actionId,                                   // from the sent notification
  strategyQualifiedId: "voice.voice",
  userId,                                     // the person the handle was minted for
  replayKey: `voice:${callId}:acknowledge`,   // a repeated answer is a no-op
});
```

It runs the stored action AS the handle's recipient, so the owning plugin enforces the same access rules as the UI. A handle minted for someone else, for another channel, or an expired one is refused. `NotificationSendContext.notificationId` lets a strategy key its delivery on the notification so a retried delivery is idempotent. A channel that delivers later can first ask `directAcknowledge.isStillNeeded({ actionId, strategyQualifiedId, userId })`: it is false when somebody already took care of the alert, and true whenever that cannot be told. An acknowledge action answers it with its optional `isStillNeeded({ params })`. The voice platform uses this: see [Voice platform](/checkstack/developer-guide/backend/voice/).

## Test it

Call the members of your strategy directly. A digest needs no database, and a handler needs only the raw request:

```ts
import { expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { myStrategy } from "./strategy";

it("refuses a click with a wrong signature", async () => {
  const result = await myStrategy.interactions!.handle({
    request: {
      method: "POST",
      url: "https://checkstack.example.com/api/notification/interactions/my-plugin.my",
      headers: new Headers({ "x-signature": "wrong" }),
      rawBody: "{}",
    },
    strategyConfig: { signingSecret: "secret" },
    logger: createMockLogger(),
    now: new Date(),
  });
  expect(result).toMatchObject({ kind: "respond", response: { status: 401 } });
});
```

## AI parity

The schedule and linked accounts are available to the assistant and MCP clients: `notification.getMyDeliverySchedule`, `notification.setMyDeliverySchedule`, `notification.listMyChatAccounts` and `notification.unlinkMyChatAccount`, with an `ai` guidance section. Confirming a link is deliberately excluded: binding a chat account is an identity decision the signed-in person makes in the browser.

## Related

- [Delivery attempts](/checkstack/developer-guide/backend/notifications/delivery/)
- [Set quiet hours and digests](/checkstack/user-guide/guides/quiet-hours-and-digests/)
- [Acknowledge incidents from chat](/checkstack/user-guide/guides/acknowledge-from-chat/)
