---
"@checkstack/auth-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-ldap-backend": minor
"@checkstack/auth-saml-backend": minor
---

Harden authentication. Existing logins, strategy configs and integrations keep working; no action is required.

- **Account linking by email (LDAP / SAML)**: new per-strategy setting `linkExistingAccountsByEmail`. An LDAP/SAML login is linked to an existing user with the same email only when it is enabled; otherwise the login is refused with a clear message. Configs saved before this release are migrated to `true` (unchanged behavior); new configs default to `false`. A user who already has an account for the strategy (or the exact directory identity) always logs in. Linked identities are now recorded as account rows. `upsertExternalUser` accepts the new optional `linkExistingAccountsByEmail` input (omitted = `true`).
- **Strategy enable toggle enforced**: `getOwnStrategyConfig` now also returns `enabled`; LDAP login and SAML login / ACS refuse to create sessions while the strategy is disabled.
- **LDAP**: usernames are RFC 4515-escaped in the search filter (every `{0}` is replaced), non-string credentials are rejected, "unknown user" and "wrong password" share one message, and failed attempts are throttled per username (30 per 15 minutes) via a shared Postgres counter (new `checkLoginThrottle` / `recordLoginFailure` service procedures).
- **SAML**: accepted assertions are recorded in a new shared `consumed_one_time_id` table until `NotOnOrAfter` and replays are rejected (new `consumeOneTimeId` service procedure; `InResponseTo` is still not enforced, so IdP-initiated SSO keeps working). IdP metadata fetched from a URL is cached for one hour in the platform cache and fetched with a 10 second timeout.
- **Delegated administration**: `updateUserRoles`, `createRole`, `updateRole`, `updateApplication` and `regenerateApplicationSecret` require a non-`*` caller to hold every access rule being granted (or held by the application being modified), and a non-`*` caller can no longer remove the admin role from an administrator. `*` administrators are unaffected.
- **Multi-pod auth reload**: changing strategies, the registration toggle or MCP/OAuth settings now rebuilds better-auth on every replica (broadcast hook, plus a one-minute settings check as a safety net). The user-create hook reads the registration setting live.
- **Onboarding**: self-service sign-up (email or social) is refused until onboarding created the first administrator.
- **Client IP**: new opt-in `CHECKSTACK_TRUSTED_PROXY_HOPS` env var derives the client IP from the right side of `X-Forwarded-For` for better-auth's limiter, the DCR limiter and session IPs. Unset keeps the previous behavior.
- Profile email changes reset `emailVerified`; password resets revoke all of the user's sessions; the internal trusted-login bridge compares its secret in constant time.
- `createSession` and `findUserByEmail` are restricted to `auth-*` service callers, `getUserById` to `auth-*`, `catalog`, `incident` and `maintenance`.
- `resolveResourceNames` only resolves names for resources granted to a team the caller belongs to (global `teams.read` holders resolve everything).
- New migration `0012` adds the `consumed_one_time_id` table.
