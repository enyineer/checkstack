---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/oncall-common": minor
"@checkstack/oncall-backend": patch
"@checkstack/oncall-frontend": patch
---

The escalation policy editor warns about people an alert cannot reach outside the app.

It lists everyone in the policy who has no working notification channel: nothing is set up or confirmed, or every channel is switched off. An alert to them only appears in Checkstack.

For plugin authors: the service procedure `listUsersWithoutAlertChannel` answers the same question, and `notifyUsers` accepts `notificationIds` chosen by the caller.
