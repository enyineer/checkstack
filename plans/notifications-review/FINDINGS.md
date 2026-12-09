# Notifications review: findings

Scope: in-app notifications (inbox, bell, subscriptions) and the external channels
(Discord, Slack, Teams, Telegram, email, webhook, Pushover, Gotify, Webex, Backstage).

## 1. Pagination and cap bugs

| # | Where | Problem | Fix |
|---|-------|---------|-----|
| 1 | Inbox page and bell | Paged raw rows (20 / 5) and grouped by `collapseKey` in the browser, so a thread was split across pages and counts were wrong | New `getNotificationThreads` pages over threads (exact `count` / `unreadCount`, members capped at 25). `markAsRead({ threadKey })`, `deleteNotificationThread` |
| 2 | `catalog-backend/src/notification-access.ts` | Sent all system ids to auth `listAccessibleObjectIds` (cap 500); above 500 systems it failed closed and hid every group | Chunks of 500, merged per principal. Test with 1200 systems |
| 3 | `BulkSubscriptionStatusProvider` | `getMySubscriptionStatus` caps `groupIds` at 500; larger pages failed silently, every bell showed unsubscribed | `fetchSubscriptionStatusChunked`. Test with 1250 ids |
| 4 | `notifyForSubscription` | `resourceKeys` max 100, subjects max 50, `excludeUserIds` max 1000; large incidents were dropped | Raised to 1000 / 500 / 10 000 (additive) |
| 5 | Bell | Unmounted its popover while loading | Trigger stays mounted |

## 2. In-app review

- Links use `resolveRoute`; the hard-coded `/notification/settings` is gone.
- One set-based query per page, cached and invalidated on mark read / delete.
- Filter change resets paging, empty pages step back, unread empty state, aria-labels, truncation note for long threads.

## 3. Channel rendering (shared model: `toRichNotification`)

| Channel | Now |
|---------|-----|
| Discord | Severity-coloured embed, linked title, fields, Affected, footer, timestamp, `allowed_mentions` none |
| Slack | Block Kit attachment plus fallback text; `<!channel>` neutralised |
| Teams | Adaptive Card with FactSet, affected and action button |
| Telegram | HTML mode, bold title, emoji, inline link button, previews off, <= 4096 |
| Email | Facts table, source / time, image, http(s)-only hrefs, safe From and subject, full plain text |
| Webhook | v1 plus optional `source`, `fields`, `occurredAt`, `imageUrl` |
| Pushover / Gotify / Webex / Backstage | Same content within each service's limits |

All renderers are pure functions with payload, escaping and truncation tests.

## 4. Remaining proposals (done)

- Done: digest and quiet hours for external channels. Per user, with a time zone; hourly and daily digest modes per channel; critical bypass; durable Postgres state and a claim-based flush job (exactly once across pods); native digest rendering per channel. Settings > Personal > Notifications > Delivery schedule.
- Done: interactive Acknowledge buttons for Slack, Discord and Telegram (Teams cannot: Graph chats carry no action buttons). Signatures verified (Slack signing secret, Discord Ed25519 public key, Telegram secret token), replays rejected, clicker mapped through a confirmed account link, action run as that user through the real `triage.acknowledge` procedure path.
- Done: thread replies for incident and maintenance updates. External message id stored per (thread, channel, recipient); Slack bot mode and Telegram reply, Discord references and edits the original, SMTP uses In-Reply-To and References, Teams prefixes the title; fallback to a new message when the original is gone.
- Done: delivery attempts filter by channel, status and time range, server-side before paging, with indexes.
