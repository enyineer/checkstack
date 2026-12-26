---
"@checkstack/integration-webhook-backend": patch
---

Fix the webhook action not asking for a retry after a request timeout: the abort error reads "The operation timed out.", which the retry check (`timeout`) never matched, so a timed-out delivery failed without the 30 second retry hint. Found by the new real-HTTP integration test.
