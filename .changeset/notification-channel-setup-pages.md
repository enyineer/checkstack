---
"@checkstack/notification-frontend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
---

Delivery channels (email, Slack, Discord, Teams, Telegram, ...) are now set up on their own page instead of an expand-in-place card. Settings > Notification routing lists one compact row per channel with its icon, description and status (Enabled, Disabled or Not configured) and a Set up or Edit link. Each channel opens at `/settings/notification-routing/channel/:strategyId` and is built on the shared connector setup kit: the channel's own setup guide ("Before you start"), its settings in the sections the plugin declares (a channel without sections is one "Settings" section), a Test step, and a Status step with the enable switch (a disabled channel keeps its settings but delivers nothing). A blank secret keeps the stored value, and leaving with unsaved changes asks first. Personal channels keep their sign-in and matching panel on the page once the channel is on.

New `notification.testDeliveryStrategy` procedure (notification admins, same rule as `updateDeliveryStrategy`): validates a draft channel configuration, merges blank secrets from the stored one and delivers a test message to the caller's own address on that channel, without saving anything. It returns `{ ok, message, details?, durationMs? }`; a transport failure is `ok: false` with the error (secrets masked), and a caller with no address on the channel is told where to add one. Also exposed to the AI tools in the channels settings section.

`notificationRoutingSettingsPage` gains the `channelSetup` sub-route (`notificationRoutes.routes.channelSetup`). The personal channel cards are unchanged: their forms have at most two fields.
