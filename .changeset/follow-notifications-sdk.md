---
"@checkstack/ai-backend": major
"@checkstack/screenshots": patch
---

Follow the notification contract's move from subscriptions to follows: the generated SDK
exposes `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`,
`listAlertTypes` and `notifyFollowers`. A one-time ai-backend migration
rewrites the removed tool names (`notification_subscribe`,
`healthcheck_notifySystemSubscribers`, ...) in stored AI memories, skills and
conversations to their replacements.

The SDK's `notification.subscribe`, `unsubscribe`, `getSubscriptions`, `getGroups`, `getMySubscriptionStatus`, `listSubscriptionSpecs`, `resolveSubscriptionInheritance` and `notifyForSubscription` are gone with the contract procedures (listed in the follow-notifications changeset). Use `setFollow`, `unfollow`, `listMyFollows`, `getFollowStates`, `listAlertTypes` and `notifyFollowers`.

BREAKING CHANGES:
- The AI tools `healthcheck.notifySystemSubscribers` / `notifySystemGroupSubscribers` are now `healthcheck.notifySystemFollowers` / `notifySystemGroupFollowers`. MCP clients and saved prompts must call the new names (stored AI memories, skills and conversations are rewritten by the migration).
