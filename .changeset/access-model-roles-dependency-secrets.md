---
"@checkstack/dependency-common": major
"@checkstack/secrets-common": major
---

Remove the transitional legacy access-rule ids now that the auth migration rewrites stored grants.

BREAKING CHANGES:
- `dependencyAccess.map` (`dependency.map.read`) is removed and no longer registered. Use `dependencyAccess.dependency.read`; the "View dependencies" capability covers the dependency map.
- `LEGACY_SECRET_USE_ACCESS_RULE_ID` is removed from `@checkstack/secrets-common`, and `holdsSecretUseRule` no longer honours `secrets.secret.use.manage`. Use `SECRET_USE_ACCESS_RULE_ID` (`secrets.secret-reference.operate`).
