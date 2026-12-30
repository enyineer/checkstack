---
"@checkstack/ai-backend": patch
"@checkstack/ai-backend-api": minor
"@checkstack/automation-backend": patch
---

The chat, the AI analysis step and the call assistant now only use connections of the AI integration.

The dry run of the AI analysis step now accepts the same connections as a real run: the service account needs no integration permission for it.
