---
"@checkstack/ai-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/secrets-backend-vault": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/notification-backstage-backend": patch
"@checkstack/notification-smtp-backend": patch
"@checkstack/notification-webhook-backend": patch
"@checkstack/oncall-goalert-backend": patch
---

Server addresses of connections, channels and the Vault store are marked as
destinations, so changing one asks for the saved secret again. A refused Vault
save now says this at the credential field.
