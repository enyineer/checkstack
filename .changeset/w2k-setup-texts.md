---
"@checkstack/integration-common": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/integration-script-backend": patch
"@checkstack/oncall-goalert-backend": patch
"@checkstack/notification-common": patch
"@checkstack/notification-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-gotify-backend": patch
"@checkstack/notification-pushover-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-smtp-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-telegram-backend": patch
"@checkstack/notification-webex-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/healthcheck-dns-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/satellite-backend": patch
---

Clearer texts when you set up a channel or a connection, and in alerts.

- Setup guides name the field to fill in instead of "the field above", and start with the first step.
- The help of a field says something its label does not. Azure AD is now called Microsoft Entra ID.
- An escalated on-call alert keeps its title and adds "(escalated)". A satellite that returns is announced as "Satellite EU West is back online", without its region code.
