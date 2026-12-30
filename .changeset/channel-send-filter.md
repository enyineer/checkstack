---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-backend-api": minor
"@checkstack/notification-frontend": minor
"@checkstack/voice-backend": minor
"@checkstack/oncall-backend": minor
"@checkstack/problems-common": minor
---

Each person chooses what each of their notification channels receives.

Under Settings > Personal > Notification settings, every channel card now has **What to send here**: on-call alerts only, or also everything you follow, with a minimum importance and a switch for the message that something is over. On-call alerts, test messages and account messages are never left out, and the bell shows everything.

**This changes what happens after the upgrade:** the phone call channel starts on on-call alerts only, also for people who already use it. A followed problem, incident or maintenance no longer calls anybody until that person widens their phone channel. Nothing has to be done. "Nobody answered an on-call alert", sent to the owning team, still reaches the phone. All other channels behave as before.

For plugin authors: a strategy may declare `defaultFilter`, and `notifyFollowers` / `notifyUsers` accept an optional `stage` (`opened`, `update`, `over`) that says whether a message is a recovery. `notifyUsers` also accepts `onCall` for a normal message about an on-call alert. `problemMessageStage` in `@checkstack/problems-common` gives it for a problem kind.
