---
"@checkstack/integration-webhook-backend": minor
"@checkstack/integration-webhook-common": minor
"@checkstack/integration-webhook-frontend": minor
---

Detect failing webhook deliveries: `integration-webhook.delivery-failing` opens after three failed deliveries in a row to one endpoint (scheme, host and port only, never the path or query) and closes 5 min after a successful delivery. The evidence shows the endpoint, the last status and error, the failures in a row and the run. Readable with the integrations manage rule, whose holders are told without a follow. Failures in a row are counted in the new `webhook_endpoint_health` table, so every pod agrees. New packages `@checkstack/integration-webhook-common` (the kind and alert type) and `@checkstack/integration-webhook-frontend` (the evidence renderer).
