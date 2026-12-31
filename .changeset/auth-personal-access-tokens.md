---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Personal access tokens and the GitOps to Secrets grant migration.

- New `personal_access_token` table (migration). `Authorization: Bearer ckpat_<id>_<secret>` is accepted on the API and the MCP endpoint, independent of the MCP OAuth toggle. The token acts as its owner with the owner's live roles, rules and teams, so it never holds more than the owner does right now; expired and revoked tokens are rejected.
- New procedures `createPersonalAccessToken` (excluded from AI exposure, refused when the request itself uses a PAT or an OAuth token), `listPersonalAccessTokens` and `revokePersonalAccessToken`. Create and revoke emit the `auth.personal-access-token.changed` audit hook.
- Settings > Personal > API tokens descriptor (`apiTokensSettingsPage`).
- Migration copies every role grant of `gitops.secret.read` / `gitops.secret.manage` to `secrets.secret.read` / `secrets.secret.manage`.
- Principals authenticated by an OAuth access token are recognizable, so such a token cannot create another credential (`credential` on `RealUser`).
