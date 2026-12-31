---
"@checkstack/backend-api": major
"@checkstack/auth-common": major
"@checkstack/auth-backend": patch
"@checkstack/ai-backend": patch
"@checkstack/triage-backend": patch
---

`RealUser` declares every field it has. It used to accept any property, so a misspelled `user.accessRule` compiled as `unknown` and read as "not set" in authorization code. The one thing the platform kept in undeclared properties, which token signed a request in, is now the typed field `credential`.

BREAKING CHANGES:

- `RealUser` has no index signature. Reading or setting a field it does not declare is a type error, and the user record's other columns (`image`, `emailVerified`, `createdAt`, `updatedAt`) are no longer on the principal.
- `principal.viaOAuthToken` is `principal.credential?.kind === "oauth-token"` (with the granted `scopes`), and `principal.personalAccessTokenId` is the `tokenId` of `{ kind: "personal-access-token" }`.
- `MCP_WRITE_TOOLS_MARKER` is removed from `@checkstack/auth-common`. Use `writeToolsLevelFromScopes(credential.scopes)`.
