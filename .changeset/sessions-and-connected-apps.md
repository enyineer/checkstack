---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
---

Add "Sessions & connected apps": every way an account is signed in (browser sessions from any sign-in method, and OAuth / MCP clients) is listed and can be revoked for real.

- New self-service procedures `listMySessions`, `revokeMySession` and `revokeAllMyOtherSessions` (always scoped to the caller), admin procedures `listUserSessions`, `revokeUserSession` and `revokeAllUserSessions` (gated on `auth.users.manage`), and `listOAuthClients` / `deleteOAuthClient` (gated on `auth.strategies.manage`).
- Revoking an OAuth client deletes its consent AND every access and refresh token it holds for the user, so the bearer token and the refresh grant both stop working immediately (Better Auth's `delete-consent` alone left issued tokens valid). Revoking a browser session also ends the OAuth tokens bound to it; "sign out everywhere" revokes `offline_access` grants too.
- Revoked browser sessions are rejected on every pod even while Better Auth would still serve them from its 5 minute signed cookie cache, via a revocation marker in the shared auth cache (requires a distributed cache backend for multi-pod deployments, like the rest of the auth cache).
- The profile page gets a "Sessions & connected apps" card, the Users & Roles table a per-user sessions dialog, and the MCP Server tab a "Connected clients" table.
- The MCP Server tab can now configure the OAuth access token lifetime (default 1 hour, 5 minutes to 24 hours) and the sliding refresh token lifetime (default 30 days, 1 hour to 365 days). Existing saved settings keep the previous defaults.

BREAKING CHANGES: `mcpOAuthSettingsSchema` (`getMcpOAuthSettings` / `setMcpOAuthSettings`) now requires `accessTokenTtlSeconds` and `refreshTokenTtlSeconds`; RPC callers of `setMcpOAuthSettings` must send both.
