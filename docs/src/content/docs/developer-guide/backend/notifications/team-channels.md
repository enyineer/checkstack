---
title: "Team channels"
description: "How a strategy serves team destinations, how team follows are filtered to what the team can read, and where team channel state lives."
---

A team channel is a shared destination (a Slack channel, a webhook, a mailbox) that a team manager configures for a team. The team follows resources like a person does, and `notification-backend` delivers to its channels only the notifications the TEAM can read. This page covers the strategy contract, the read filter for team principals and the storage. For the person-facing follow model see [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/).

## Serving teams from a strategy

A strategy opts in with the optional `team` field of `NotificationStrategy`. The platform stores the address per channel in the encrypted config store, verifies it with a code and calls the strategy's normal `send()` with the recipient `toRecipient` returns.

```ts
// plugins/notification-slack-backend/src/index.ts
capabilities: { team: true }, // registration fails without it
team: {
  // Stored per channel, so it is versioned like any stored config.
  address: new Versioned({ version: 1, schema: slackUserConfigSchema }),
  // Shown in lists and logs: never return a token or a full webhook URL.
  describe: ({ address }) =>
    address.channelId ? `Slack channel ${address.channelId}` : "Slack incoming webhook",
  // What send() receives as `contact` and `userConfig`.
  toRecipient: ({ address }) => ({ contact: address.webhookUrl, userConfig: address }),
  instructions: "Create an incoming webhook for the team's Slack channel and paste its URL.", // Text
},
```

The contract in `@checkstack/notification-backend-api`:

```ts
export interface NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress> {
  address: Versioned<TTeamAddress>;
  describe(args: { address: TTeamAddress }): string;
  toRecipient(args: { address: TTeamAddress }): {
    contact: string;
    userConfig: TUserConfig | undefined;
  };
  list?(args: {
    strategyConfig: TConfig;
    query: string;
    logger: Logger;
  }): Promise<NotificationTeamDestinationOption<TTeamAddress>[]>;
  canList?(args: { strategyConfig: TConfig }): boolean;
  instructions?: NotificationInstructions; // markdown Text (or a function of the public base URL)
}

export interface NotificationTeamDestinationOption<TTeamAddress> {
  address: Partial<TTeamAddress>; // replaces what the manager typed
  label: Text; // what the picker shows
  description?: Text;
}
```

- Mark credential fields of the address with `secret()`: the full address is encrypted at rest and the channel row keeps only the redacted copy. That includes a webhook URL whose path carries a token. On an update a blank secret field keeps the stored value and `null` removes it. When a release marks an existing field as secret, stored addresses keep working and are encrypted after the start.
- Implement `list` when the strategy can find destinations itself (a Backstage group, a Slack channel list). The UI then shows a picker next to the address form. An option fills only the fields it knows (`Partial<TTeamAddress>`); a pick replaces the whole address, a stored secret included. Never put a credential (a webhook URL with its token) in an option: every team manager sees it.
- Implement `canList` when `list` needs admin config (a bot token). Without it the picker is always offered. A `list` that throws is logged and shown as an empty picker.
- During `send()` for a team, `userId` is `team:<teamId>`. Do not look it up as a user.

Webhook, Slack, Discord, Telegram, email and Backstage serve teams today. Three of them implement `list`:

| Strategy | Needs | Option fills | Delivery without a webhook |
| --- | --- | --- | --- |
| Backstage | the catalog connection | `entityRef` of a group | always (group inbox) |
| Slack | admin bot token (`channels:read`, `groups:read`) | `channelId` | `chat.postMessage` through the bot |
| Discord | admin bot token and server ID | `channelId` | `POST /channels/<id>/messages` through the bot |

A Slack or Discord team address is a webhook URL, a channel id, or both; a channel-only address reaches `send()` as `contact = slack-channel:<id>` / `discord-channel:<id>` with no `userConfig`, and is delivered through the bot. Telegram cannot list chats (the Bot API has no "list my chats" call), email and webhook have nothing to list, and Microsoft Teams does not serve team channels: its bot only messages people. Use the Webhook channel with a Teams Workflows webhook for a Teams channel instead.

A strategy can serve both people and teams. Backstage reaches a person at a proven personal address (`personal`, see [Delivery strategies](/checkstack/developer-guide/backend/notifications/strategies/)) and a team at a group, through the same `send()`: the `contact` is a `user:` ref for a person and a `group:` ref for a team. The two address types are separate generics, `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>`.

During team delivery the payload carries `alertType` and `thread.key`, like personal delivery, so channels that group by topic or update one entry in place (Backstage `topic` and `scope`) behave the same for teams.

## Verification and egress

A new channel, and a channel whose address changed, is unverified and receives nothing. `sendTeamChannelCode` issues a code through [`coreServices.verification`](/checkstack/developer-guide/backend/verification-codes/) (purpose `notification.team-channel`, subject `team-channel:<id>`) and sends it with the strategy itself. The challenge context carries a fingerprint of the address, so a code issued for an old address cannot verify a new one. Code sends are limited to 5 per team per minute on the shared cache, so the limit holds across pods.

Every URL in an address passes the outbound egress guard before it is stored, so a manager cannot point a channel at cloud metadata or another blocked host.

`updateTeamChannel` with a changed address works like create: the address is validated (secret fields left blank keep the stored value), `verifiedAt` is cleared and a fresh code is sent to the new address, returned as `code`. A rename or a schedule change keeps the verification.

## Who may manage a team's channels

All team channel procedures are `access: []` and authorized in the handler. Writes go through the pure `canManageTeamChannels`: a manager of the team, a holder of `notification.notification.manage` or a service caller. The two reads `listTeamChannels` and `listTeamFollows` go through `canViewTeamChannels`, which also lets the team's other members in (read-only); `getTeamChannelAccess` returns both verdicts (`canManage`, `canView`) for the UI. Anyone else gets `FORBIDDEN`, an unknown team `NOT_FOUND`. The decisions are pinned per principal kind in `team-channel-access.test.ts` and documented with an `accessNote` on every procedure.

## The setup pages

The team page lists a team's channels (`TeamChannelsSection`, mounted by the `TeamDetailSectionsSlot` extension `team.channels`); adding and editing happen on full pages built on the connector setup kit (`ConnectorSetupLayout`, `useConnectorSetup`, see [Editor pages](/checkstack/developer-guide/frontend/editor-pages/)). Both routes live in `notificationRoutes` below the team's route `auth.teams`. Their address is under `/settings`, so the settings sidebar stands beside them and marks **Teams and access**; the old addresses (`/notifications/teams/:teamId/channels/new`) redirect. Their gate is "manages any team, or holds the notification admin rule". The page then asks `getTeamChannelAccess` for the exact team, because the handlers, not the route, decide who may change which team.

```ts
// notification-common/src/routes.ts
// mount: "/settings/team-channels"
teamChannelNew: { path: "/:teamId/new", ia: { parentRoute: { id: "auth.teams" }, label: "New team channel" } },
teamChannelEdit: { path: "/:teamId/:channelId", ia: { parentRoute: { id: "auth.teams" }, label: "Edit team channel" } },
```

The flow follows the real procedures. Adding calls `createTeamChannel` (it stores the channel and sends the first code in one step), then `confirmTeamChannel`, then `updateTeamChannel` for the delivery schedule, since create takes none. Editing calls `updateTeamChannel` with only what changed, and the `code` it returns when the address changed. The pure rules (which step is active, the save bar's label, which sections are locked, what blocks the primary action, the resend cooldown) live in `teamChannelSetup.logic.ts` and are unit tested. `listTeamChannelStrategies` returns only the types that are turned on, so the type picker never shows a disabled card. There is no test-send procedure for a team channel: the verification code is the test.

## What a team receives

A team is a read principal of its own (`{ kind: "team", teamId }`), never "the union of its members". A notification resource access resolver answers for teams keyed by `principalKey` (`team:<teamId>`):

- Catalog answers through `auth.filterTeamReadable`: the team's grants, inherited links and public objects.
- Team-scoped targets (automations, telemetry sources) use `createResourceGatedAccessResolver`: a team reads what it holds a grant on, inherits through a linked system, or what is public.
- Targets gated by a rule only (the SLO digest, satellites, the queue, GitOps providers, script packages) use `createRuleGatedAccessResolver`: a person needs the rule, a team needs a current manager who holds it (`auth.filterTeamsVouchedByManagers`).
- Incidents, maintenances and health checks have no resolver: they are judged by the catalog systems they carry as parents. `scripts/notification-target-parent-governance.test.ts` pins this with the real subject builders.
- An alert type may declare `readRules` (anomaly alerts need the anomaly feed rule). For a team it applies the same manager vouch, both at `setTeamFollow` and at send time.
- A target with no resolver and no governed parent fails closed for teams. Teams cannot follow `everything`. `scripts/notification-target-governance.test.ts` fails when a new notification target is neither resolver-governed nor parent-governed.

> [!IMPORTANT]
> A resolver that returns nothing for a team principal hides the notification from every team channel. That is the safe default. Never answer a team by checking one of its members.

## Delivery

Team delivery runs in the same dispatch as personal delivery, after the follow graph and the team read filter. Each channel gets one delivery row per notification key (idempotent across retries and pods), a message that a newer one of the same thread has overtaken is not sent again, follow-ups thread under the channel's first message where the strategy supports threads, and `lastDeliveredAt` / `lastError` are stored on the channel for the UI.

Team channels reuse the personal delivery machinery rather than a copy of it. The recipient id of a channel in that machinery is `team-channel:<channelId>` (`teamChannelRecipient`), which never collides with a user id:

- **Schedule.** Each channel row stores a schedule (`deliveryMode`, `dailyAt`, quiet hours). After claiming the delivery row, `deliverOne` asks the same pure `decideDelivery` a person's channel uses. A hold inserts a `notification_digest_items` row for the channel's recipient id instead of sending.
- **Digests.** The digest flush job claims held items as before; `routeDigestDelivery` hands a `team-channel:` group to `teamChannels.deliverDigest` (which re-resolves the channel and drops the items when it was removed, turned off or re-addressed) and everything else to the person path. Claims, leases and retries are shared.
- **Acknowledge.** When `notifyFollowers` carries `acknowledge` and the event is not a resolve, one interaction handle per channel is minted for the channel's recipient id where the strategy reports `interactions.isEnabled`. A click acts as the Checkstack user linked to the clicking chat account. An unlinked click is linked in two confirmed steps. First, `startClickerChatLink` issues a challenge whose verification user is the clicking chat account (`clickerPrincipalId`), so the per-user issue budget counts per clicker, never per channel; the reply carries only the link (`linkClicker=<strategyId>:<externalUserId>`), no code. The signed-in person who opens it calls `claimChatLink`, which records the claim in `notification_chat_link_claims` (one row per chat account, 15 minutes, shared Postgres so every pod sees it). The chat account's next click spends the claim (delete-returning) and issues a normal personal code bound to the CLAIMING user with `startChatLink({ claimed: true })`, in a reply that names that user. Only the claimant can redeem it through `confirmChatLink` without `clicker`; `confirmChatLink` with `clicker` always returns `expired`. So a code typed into the wrong session never links anyone.

## Test your team destination

```ts
import { expect, it } from "bun:test";
import { myStrategy } from "./strategy";

it("never shows the webhook token", () => {
  const address = { webhookUrl: "https://chat.example.com/hooks/s3cret" };
  expect(myStrategy.team!.describe({ address })).not.toContain("s3cret");
  expect(myStrategy.team!.toRecipient({ address }).contact).toBe(address.webhookUrl);
});
```

## Where the state lives

| State | Storage |
| --- | --- |
| Channels | `notification_team_channels` (redacted address, verification time) |
| Full address | Config store, id `team-channel-address:<channelId>`, secrets encrypted |
| Team follows | `notification_team_follows` |
| Deliveries (idempotency) | `notification_team_deliveries`, pruned after the retention window |
| Schedule | Columns of `notification_team_channels` |
| Held alerts | `notification_digest_items` with `user_id = team-channel:<channelId>` |
| Acknowledge handles | `notification_interaction_actions` with the channel's recipient id |
| Threads | `notification_team_thread_messages` |
| Code rate limit | Shared cache, fixed one-minute window per team |

Every read resolves from Postgres or the shared cache, so each pod answers the same. When a team is deleted, a work-queue listener on `authGrantHooks.teamGrantsChanged` (one pod claims each change) removes its channels, their stored addresses and its follows.

## AI

The procedures declare `meta.ai`. `notification.proposeTeamChannel` is a hand tool with a dry run that validates the whole draft (strategy, address schema, egress) and shows a before and after for an edit. The `team-channels` guidance section describes the chain: find the team, list the channel types, propose, then send and confirm the code.
