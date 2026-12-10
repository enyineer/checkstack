---
"@checkstack/auth-common": major
"@checkstack/auth-backend": minor
---

Remove the deprecated flat-rule-list role procedures from the auth v1 contract before 1.0.0 freezes it.

BREAKING CHANGES:
- `auth.createRole` is removed from `authContract` (REST, oRPC, SDK and AI tools). Use `createCustomRole` (`basePreset`, `addedCapabilities`, `removedCapabilities`, `extraRules`).
- `auth.updateRole` is removed from `authContract`. Use `updateCustomRole`.
