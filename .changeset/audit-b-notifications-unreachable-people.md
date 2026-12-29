---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": minor
"@checkstack/oncall-frontend": minor
"@checkstack/catalog-frontend": patch
---

An on-call alert no longer waits for people it could not reach, and you see beforehand who that would be.

- When no channel outside Checkstack reached anybody of a step, the next step of the escalation policy follows after at most 2 minutes instead of the full time of the step. The timeline of the alert says why. The last step keeps its time.
- The escalation policy editor and the schedule editor list the people who have no working notification channel: nothing is set up or confirmed, or every channel is switched off. An alert to them only appears in Checkstack.
- Home has a new coverage gap: the systems whose alerts go, right now, to such a person.
- Saving an escalation policy no longer fails because the check of its people failed.

For plugin authors: the service procedure `listUsersWithoutAlertChannel` answers who cannot be reached, and `notifyUsers` accepts `notificationIds` chosen by the caller. A delivery it returns can carry `pending: true`: its outcome is not known yet.
