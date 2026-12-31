---
"@checkstack/secrets-common": major
---

Stored secrets are checked in one place, so the helper for it is no longer public.

BREAKING CHANGES:
- `holdsSecretUseRule` is no longer exported. Use `authorizeStoredSecretUse` or `authorizeSecretReferences`.
