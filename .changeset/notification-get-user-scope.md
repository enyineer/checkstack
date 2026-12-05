---
"@checkstack/auth-common": patch
"@checkstack/backend-api": patch
"@checkstack/notification-backend": patch
---

Fix every external notification channel (Discord, email, Slack, ...) failing with "Service 'notification' is not allowed to call this endpoint".

The service allowlist added to `AuthApi.getUserById` left out the `notification` plugin, which resolves the recipient before each external delivery, `sendTransactional`, and the per-channel test send. `notification` is now on the allowlist. The scope matcher is extracted into `isServiceAllowedByScope` in `@checkstack/backend-api`, and notification-backend pins its access with a test against the real contract, since mocked RPC clients bypass the middleware check.
