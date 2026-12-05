---
title: "Custom auth plugins"
description: "Build a custom authentication strategy as a plugin: the auth-* naming convention, Wildcard Scope Pattern, and identity assertion contract."
---

Checkstack's architecture supports building custom internal or third-party authentication plugins. To ensure secure privilege isolation, the core API enforces a strict naming convention for plugins attempting to synchronize external users.

For the operator-facing view of built-in strategies (SAML, LDAP, GitHub OAuth) see [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/). For error redirect handling, see [Auth error handling](/checkstack/developer-guide/security/auth-error-handling/).

## The `auth-*` naming convention

If your plugin provides an authentication strategy (and thus needs to securely call internal identity endpoints like `upsertExternalUser`), its plugin ID **MUST** begin with the `auth-` prefix (e.g., `auth-custom-backend`).

Checkstack uses a **Wildcard Scope Pattern** (`serviceScope: ["auth-*"]`) on sensitive endpoints. This allows new authentication plugins to seamlessly integrate and assert identity claims without requiring modifications to the core platform's hardcoded allowlists, while still thoroughly blocking arbitrary plugins from escalating privileges.

## Why the wildcard

Identity endpoints like `upsertExternalUser` create or update real user records. Restricting these to a fixed list of plugin IDs would mean every new auth strategy required a core change. The wildcard scope:

- Lets new auth plugins be installed at runtime without core modifications.
- Blocks non-auth plugins from calling identity endpoints by enforcing the prefix at the scope check.
- Makes it obvious from the plugin ID alone that a plugin claims auth privileges.

## Endpoints available to auth plugins

These `AuthApi` service procedures are scoped to `auth-*` plugins:

| Procedure | Purpose |
|-----------|---------|
| `getOwnStrategyConfig` | Returns `{ config, enabled }` for the calling strategy. Your plugin MUST refuse to log anyone in when `enabled` is `false`. |
| `upsertExternalUser` | Resolve or create the user for an external identity. Pass `linkExistingAccountsByEmail` from your strategy config; when omitted it defaults to `true` (historical behavior). |
| `createSession` | Mint a session (cookies) for a resolved user id. |
| `findUserByEmail` | Look up a user id by email. |
| `checkLoginThrottle` / `recordLoginFailure` | Shared per-subject failed-login throttle for strategies that verify passwords themselves. |
| `consumeOneTimeId` | Atomically mark a one-time id (e.g. an assertion fingerprint) as used until `expiresAt`; returns `firstUse: false` for a replay. |

`getUserById` is additionally callable by `catalog`, `incident`,
`maintenance` and `notification`. A typical password-verifying strategy looks like this:

```ts
const { config, enabled } = await authClient.getOwnStrategyConfig();
if (!enabled) return redirectToAuthError("Strategy is not enabled");

const { allowed } = await authClient.checkLoginThrottle({ subject: username });
if (!allowed) return redirectToAuthError("Too many failed login attempts");

if (!(await verifyPassword(username, password))) {
  await authClient.recordLoginFailure({ subject: username });
  return redirectToAuthError("Invalid username or password");
}

const { userId } = await authClient.upsertExternalUser({
  email,
  name,
  providerId: "custom",
  accountId: username,
  password: await hashPassword(crypto.randomUUID()),
  linkExistingAccountsByEmail: config.linkExistingAccountsByEmail === true,
});
```

## See also

- [Auth error handling](/checkstack/developer-guide/security/auth-error-handling/) - `redirectToAuthError` contract for surfacing failures to the user.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - operator-facing reference for the built-in strategies your plugin sits alongside.
