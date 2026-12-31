---
"@checkstack/backend-api": minor
"@checkstack/integration-common": minor
"@checkstack/integration-backend": minor
"@checkstack/integration-frontend": minor
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/storage-common": minor
"@checkstack/storage-backend": minor
"@checkstack/storage-frontend": minor
---

An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.
