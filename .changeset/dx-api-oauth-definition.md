---
"@checkstack/auth-backend-api": major
"@checkstack/auth-backend": patch
"@checkstack/auth-github-backend": patch
---

A sign-in plugin describes its OAuth provider in Checkstack's own terms only. The variant that passed options straight to better-auth's built-in providers could be used by the platform's GitHub method alone, so it is now internal (`@checkstack/auth-backend-api/host`). GitHub sign-in keeps its id, its callback URL and its stored configuration.

BREAKING CHANGES:

- `AuthOAuthDefinition` has no `protocol: "social"` any more. Describe the provider with `{ protocol: "generic", describe }`.
