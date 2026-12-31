---
"@checkstack/secrets-common": minor
"@checkstack/auth-common": patch
"@checkstack/automation-backend": patch
"@checkstack/backend": patch
"@checkstack/gitops-common": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-push-backend": patch
"@checkstack/healthcheck-push-common": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/oncall-common": patch
"@checkstack/outbound-proxy-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-common": patch
---

Secrets, tokens and URLs are "replaced" everywhere; "rotate" is gone from messages and API descriptions. A refusal to use a secret names the permission as it is called on the role page and says who can help. `@checkstack/secrets-common` exports `SECRET_USE_PERMISSION_NAME` and `secretUseHint` for that text.
