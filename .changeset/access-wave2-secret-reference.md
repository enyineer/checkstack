---
"@checkstack/secrets-common": minor
"@checkstack/secrets-backend": minor
---

Rename the secret-use rule to `secrets.secret-reference.operate` ("Use secrets in configuration", operate level) and model it as the `useInConfiguration` capability. The legacy id `secrets.secret.use.manage` is still honoured by `holdsSecretUseRule`, so existing role rows keep working until the role migration.
