---
"@checkstack/ai-backend": minor
"@checkstack/screenshots": patch
---

Follow the notification contract's move from subscriptions to follows: the generated SDK
exposes `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`,
`listAlertTypes` and `notifyFollowers`. A one-time ai-backend migration
rewrites the removed tool names (`notification_subscribe`,
`healthcheck_notifySystemSubscribers`, ...) in stored AI memories, skills and
conversations to their replacements.

BREAKING CHANGES:
- The SDK's `notification.subscribe`, `unsubscribe`, `getSubscriptions`, `getGroups`, `getMySubscriptionStatus`, `listSubscriptionSpecs`, `resolveSubscriptionInheritance` and `notifyForSubscription` are removed. Use `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`, `listAlertTypes` and `notifyFollowers`.
- The AI tools `healthcheck.notifySystemSubscribers` / `notifySystemGroupSubscribers` are now `healthcheck.notifySystemFollowers` / `notifySystemGroupFollowers`.
