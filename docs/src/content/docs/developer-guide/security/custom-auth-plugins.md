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
| `upsertExternalUser` | Resolve or create the user for an external identity. It never links by email: an unknown identity whose email belongs to an existing user becomes a link request. Returns `{ outcome: "signed-in", userId, created, linked }`, or `{ outcome: "link-pending", linkFlowToken }` for a pending request (answer with `linkPendingResponse`, below); a denied request fails with `FORBIDDEN`. Pass `linkIntent` (a bound intent `{ token, binding }` from a Connect, see below) to link the identity to the signed-in user, and `emailIsPlaceholder: true` when you synthesized the email. A Connect never applies directory roles or profile updates. |
| `bindLinkIntent` | Bind a Connect's link intent to the browser that started it. Pass the token, your provider id and the request's `Cookie` header; returns `{ outcome: "bound", binding }` only when that browser holds the signed-in session that minted the intent, otherwise `{ outcome: "refused" }`. |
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

const result = await authClient.upsertExternalUser({
  email,
  name,
  providerId: "custom",
  accountId: username,
  password: await hashPassword(crypto.randomUUID()),
  // Present only when the user started "Connect" in their profile: the
  // intent bound to THIS browser (see "Supporting Connect").
  linkIntent,
});

// The email belongs to an existing user: send the browser to the waiting
// page with the HttpOnly link-flow cookie, so the owner can approve with a
// code. Never create a session here.
if (result.outcome === "link-pending") {
  return linkPendingResponse({
    linkFlowToken: result.linkFlowToken,
    baseUrl: process.env.BASE_URL,
  });
}
const { userId } = result;

// A Connect links the identity to the signed-in user; keep their session.
if (linkIntent) return Response.json({ success: true, linked: true });
```

`linkPendingResponse` is exported by `@checkstack/auth-backend`. It answers
with a 302 to `/auth/error?error=link_request_pending` and sets the
`checkstack_link_flow` cookie (HttpOnly, `Path=/api/auth`, 30 minutes). A
`form` flow that answers with JSON must still set that cookie on its response
for the waiting page to offer **Send me a code**.

## Supporting Connect

Set `supportsLinkIntent: true` on your `AuthStrategy` so signed-in users can
connect your strategy under Settings > Profile > Sign-in methods. The frontend
mints a single-use token with `auth.createLinkIntent` and hands it to your
flow:

- A `redirect` flow is opened with `?linkIntent=<token>`. Carry it through the
  external provider (SAML uses `RelayState`).
- A `form` flow receives a `linkIntent` field in the JSON body.

A token alone links nothing. Before the identity is linked, bind the token to
the browser that started the Connect: call `bindLinkIntent` with the request's
`Cookie` header. The core checks that this browser holds the signed-in session
that minted the intent and returns a one-time `binding`; only its hash is
stored. Pass `{ token, binding }` as `linkIntent`; the core compares the
binding in constant time and consumes the intent once. So a Connect link sent
to someone else (who opens it in their own browser) is refused instead of
linking the attacker's identity to the victim.

```ts
const bound = await authClient.bindLinkIntent({
  token: body.linkIntent,
  providerId: "custom",
  cookieHeader: req.headers.get("cookie") ?? "",
});
if (bound.outcome !== "bound") {
  return redirectToAuthError(LINK_INTENT_BROWSER_MISMATCH_MESSAGE);
}
const linkIntent: BoundLinkIntent | undefined = {
  token: body.linkIntent,
  binding: bound.binding,
};
```

A `redirect` flow that leaves the browser (SAML) binds when it starts and keeps
the binding in an HttpOnly, `Secure`, `SameSite=None` cookie scoped to its
callback path, then reads, compares and clears it in the callback. A test in
`core/auth-backend/src/link-intent-binding.test.ts` fails when a
`supportsLinkIntent` strategy skips the binding.

With a `linkIntent`, do NOT create a session: the user is already signed in.
OAuth strategies registered with better-auth support Connect automatically
(`linkSocial`).

## See also

- [Auth error handling](/checkstack/developer-guide/security/auth-error-handling/) - `redirectToAuthError` contract for surfacing failures to the user.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - operator-facing reference for the built-in strategies your plugin sits alongside.
