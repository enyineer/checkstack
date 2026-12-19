---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/catalog-frontend": minor
---

Follow only some environments, and make sends retry-safe.

- A follow can be limited to environments (`environmentIds`) and can keep or drop alerts tied to no environment (`includeUnscoped`, on by default). `notifyFollowers` matches them against `originEnvironmentId`; the Follow button state uses the same decision (`getFollowStates` accepts `environmentIds` and returns `inheritedByEnvironment`).
- The Follow menu on system pages has an Environments part (All / Only some, "Also problems not tied to an environment") and says which environments still reach you through a broader follow. `FollowButton` takes an `environments` prop.
- `notifyFollowers` accepts `idempotencyKey`: the same key delivers to each user once, so a sender's retry sends nothing twice. It also accepts `defaultFollowerUserIds`, users who receive the alert when they have no follow decision at all (a mute still wins).

Existing follows keep notifying about every environment. The migration adds `environment_ids` and `include_unscoped` to follows and a partial unique index on `(user_id, idempotency_key)` to notifications.
