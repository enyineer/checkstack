---
title: "Team channels"
description: "How a strategy serves team destinations, how team follows are filtered to what the team can read, and where team channel state lives."
---

A team channel is a shared destination (a Slack channel, a webhook, a mailbox) that a team manager configures for a team. The team follows resources like a person does, and `notification-backend` delivers to its channels only the notifications the TEAM can read. This page covers the strategy contract, the read filter for team principals and the storage. For the person-facing follow model see [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/).

## Serving teams from a strategy

A strategy opts in with the optional `team` field of `NotificationStrategy`. The platform stores the address per channel in the encrypted config store, verifies it with a code and calls the strategy's normal `send()` with the recipient `toRecipient` returns.

```ts
// plugins/notification-slack-backend/src/index.ts
team: {
  // Stored per channel, so it is versioned like any stored config.
  address: new Versioned({ version: 1, schema: slackUserConfigSchema }),
  // Shown in lists and logs: never return a token or a full webhook URL.
  describe: ({ address }) =>
    address.channelId ? `Slack channel ${address.channelId}` : "Slack incoming webhook",
  // What send() receives as `contact` and `userConfig`.
  toRecipient: ({ address }) => ({ contact: address.webhookUrl, userConfig: address }),
  instructions: "Create an incoming webhook for the team's Slack channel and paste its URL.",
},
```

The contract in `@checkstack/backend-api`:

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
  instructions?: string;
}
```

- Mark credential fields of the address with `secret()`: the full address is encrypted at rest and the channel row keeps only the redacted copy.
- Implement `list` when the strategy can find destinations itself (a Backstage group, a Slack channel list). The UI then shows a picker next to the address form.
- During `send()` for a team, `userId` is `team:<teamId>`. Do not look it up as a user.

Webhook, Slack, Discord, Telegram, email and Backstage serve teams today. Backstage is the reference for `list`: its team address is a group entity ref (`group:<namespace>/<name>`) and the picker searches the catalog's groups (`plugins/notification-backstage-backend/src/catalog.ts`).

A strategy can serve both people and teams. Backstage reaches a person at a proven personal address (`personal`, see [Delivery strategies](/checkstack/developer-guide/backend/notifications/strategies/)) and a team at a group, through the same `send()`: the `contact` is a `user:` ref for a person and a `group:` ref for a team. The two address types are separate generics, `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>`.

During team delivery the payload carries `alertType` and `thread.key`, like personal delivery, so channels that group by topic or update one entry in place (Backstage `topic` and `scope`) behave the same for teams.

## Verification and egress

A new channel, and a channel whose address changed, is unverified and receives nothing. `sendTeamChannelCode` issues a code through [`coreServices.verification`](/checkstack/developer-guide/backend/verification-codes/) (purpose `notification.team-channel`, subject `team-channel:<id>`) and sends it with the strategy itself. The challenge context carries a fingerprint of the address, so a code issued for an old address cannot verify a new one. Code sends are limited to 5 per team per minute on the shared cache, so the limit holds across pods.

Every URL in an address passes the outbound egress guard before it is stored, so a manager cannot point a channel at cloud metadata or another blocked host.

## Who may manage a team's channels

All team channel procedures are `access: []` and authorized in the handler through the pure `canManageTeamChannels`: a manager of the team, a holder of `notification.notification.manage` or a service caller. Anyone else gets `FORBIDDEN`, an unknown team `NOT_FOUND`. The decision is pinned per principal kind in `team-channel-access.test.ts` and documented with an `accessNote` on every procedure.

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

Team delivery runs in the same dispatch as personal delivery, after the follow graph and the team read filter. It is instant: quiet hours, digests and Acknowledge buttons apply to people only. Each channel gets one delivery row per notification key (idempotent across retries and pods), follow-ups thread under the channel's first message where the strategy supports threads, and `lastDeliveredAt` / `lastError` are stored on the channel for the UI.

## Where the state lives

| State | Storage |
| --- | --- |
| Channels | `notification_team_channels` (redacted address, verification time) |
| Full address | Config store, id `team-channel-address:<channelId>`, secrets encrypted |
| Team follows | `notification_team_follows` |
| Deliveries (idempotency) | `notification_team_deliveries`, pruned after the retention window |
| Threads | `notification_team_thread_messages` |
| Code rate limit | Shared cache, fixed one-minute window per team |

Every read resolves from Postgres or the shared cache, so each pod answers the same. When a team is deleted, a work-queue hook on `auth.teamGrantsChanged` (one pod claims each change) removes its channels, their stored addresses and its follows.

## AI

The procedures declare `meta.ai`. `notification.proposeTeamChannel` is a hand tool with a dry run that validates the whole draft (strategy, address schema, egress) and shows a before and after for an edit. The `team-channels` guidance section describes the chain: find the team, list the channel types, propose, then send and confirm the code.
