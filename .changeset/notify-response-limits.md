---
"@checkstack/backend-api": minor
"@checkstack/notification-backend-api": patch
"@checkstack/notification-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/integration-jira-backend": patch
"@checkstack/integration-teams-backend": patch
"@checkstack/integration-webex-backend": patch
"@checkstack/secrets-backend-vault": patch
---

Answers from other servers are read up to a size limit, so a large answer
cannot exhaust the server's memory. The webhook action records only the start
of an answer. New `withBoundedBody` and `readTruncatedText` helpers.
