---
"@checkstack/backend-api": minor
"@checkstack/outbound-proxy-backend-api": minor
"@checkstack/outbound-proxy-backend": patch
"@checkstack/notification-backend-api": patch
"@checkstack/notification-backend": patch
"@checkstack/backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/updates-backend": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/auth-saml-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/gitops-github-backend": patch
"@checkstack/gitops-gitlab-backend": patch
"@checkstack/k8s-events-backend": patch
"@checkstack/notification-discord-backend": patch
"@checkstack/notification-slack-backend": patch
"@checkstack/notification-teams-backend": patch
"@checkstack/notification-webex-backend": patch
"@checkstack/oncall-goalert-backend": patch
"@checkstack/voice-twilio-backend": patch
"@checkstack/storage-s3-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/secrets-backend-vault": patch
---

Answers of other servers are limited in size: 32 MiB by default in every shared
client, with a larger limit for a Backstage catalog and package metadata. New
`boundedFetch` and `createBoundedFetch` in `@checkstack/backend-api`.
