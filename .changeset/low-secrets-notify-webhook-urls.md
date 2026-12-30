---
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-webhook-backend": patch
---

The webhook URL of a Slack, Discord or webhook channel is a secret field, for people and for teams.

It is encrypted at rest and no longer returned to the browser, the API or AI tools. Saved channels keep working: a stored URL is encrypted after the upgrade without a save, and the edit form shows it as stored. Leave the field blank to keep it.
