---
"@checkstack/integration-jira-backend": minor
"@checkstack/integration-webex-backend": patch
"@checkstack/secrets-backend-vault": patch
---

The Jira transition step has an optional target status: an issue already in it
counts as done, also when Jira no longer offers the transition. The Webex space
picker says why it could not list spaces. Vault credentials up to 20,000
characters can be saved.
