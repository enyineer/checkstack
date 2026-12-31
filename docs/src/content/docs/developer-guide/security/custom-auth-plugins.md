---
title: "Custom auth plugins"
description: "Build a custom authentication strategy as a plugin: the auth-* naming convention, Wildcard Scope Pattern, and identity assertion contract."
---

Checkstack's architecture supports building custom internal or third-party authentication plugins. To ensure secure privilege isolation, the core API enforces a strict naming convention for plugins attempting to synchronize external users.

For the operator-facing view of built-in strategies (SAML, LDAP, GitHub OAuth) see [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/). For error redirect handling, see [Auth error handling](/checkstack/developer-guide/security/auth-error-handling/).

## Define the strategy

A sign-in method is an `AuthStrategy` from `@checkstack/auth-backend-api`, contributed through `authStrategyExtensionPoint`. A strategy plugin depends on that package only, never on `@checkstack/auth-backend`. An `AuthStrategy` is a `RegistryDefinition`, so it carries the shared `label`, `description`, `icon`, `order`, `category`, `docsUrl`, `keywords`, `deprecated` and `stability` fields, plus its stored config as a versioned `config`.

```ts
import { Versioned } from "@checkstack/common";
import {
  authStrategyExtensionPoint,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";

const strategy: AuthStrategy<Config> = {
  // Qualified by the contributing plugin: "<pluginId>.<local id>".
  id: "auth-acme.sso",
  kind: "external",
  label: "Acme SSO",
  description: "Sign in with your Acme account",
  icon: "KeyRound",
  category: "enterprise",
  order: 40,
  config: new Versioned({ version: 1, schema: configSchemaV1 }),
  clientFlow: { type: "redirect", target: "/api/auth-acme/login" },
};

// in your plugin's init:
env.getExtensionPoint(authStrategyExtensionPoint).register(strategy);
```

The platform never branches on a strategy id. How a method behaves is declared:

| Field | Meaning |
|-------|---------|
| `kind` | `"local-credential"`: better-auth stores and verifies the password (at most one strategy). `"oauth"`: better-auth drives an OAuth 2.0 / OIDC provider. `"external"`: your plugin serves its own sign-in endpoint and calls `upsertExternalUser`. |
| `capabilities` | Informational flags the admin pages and the AI read; `roleSync: true` says the method maps directory groups to roles. Served as `capabilities` on the strategy DTO. |
| `defaultEnabled` | Whether the method is on for a fresh install with no stored choice. Defaults to `false`. |
| `requiresManualRegistration` | Whether people register on a sign-up form. Defaults to `kind === "local-credential"`. |
| `supportsLinkIntent` | Whether a signed-in user can Connect an `external` method (see below). An `oauth` method always supports Connect; a `local-credential` method never does. |
| `clientFlow` | How the browser starts the sign-in; required for `external`. |
| `oauth` | Required for `oauth`: the better-auth provider definition (see below). |
| `isConfigured` | Whether the settings are enough to sign somebody in. Declare it only when settings are optional in the form although the method cannot work without them; until it answers `true`, the method list shows "Not set up". A missing required setting is noticed without it. |
| `setup`, `adminInstructions`, `testConnection` | The setup page (see below). |
| `onConfigChanged`, `dispose` | Lifecycle (see below). |

### Ids and ownership

`id` is persisted: config rows, `account.providerId` and the callback URL registered at the identity provider all use it. A new strategy's id must be qualified by its plugin (`auth-acme.sso`); the registry refuses an unqualified id, an id in another plugin's namespace, and a duplicate (the error names both plugins). The four built-in ids that predate the rule (`credential`, `github`, `ldap`, `saml`) stay as they are and can only be registered by their own plugins (`auth-credential`, `auth-github`, `auth-ldap`, `auth-saml`). `upsertExternalUser` also checks that the `providerId` is a strategy your plugin registered, so a plugin can never write accounts for another sign-in method.

### The client flow

`clientFlow` is declared once, in `@checkstack/auth-common` (`AuthClientFlow`), and served unchanged to the login page. Labels are `Text`.

| Flow | Behavior |
|------|-----------|
| `{ type: "redirect", target }` | The browser navigates to a URL your plugin serves (SAML). |
| `{ type: "form", target, fields, submitLabel? }` | The login page collects `fields` and POSTs them as JSON (LDAP). A field is `{ name, label, type, placeholder?, description?, autocomplete?, required? }`; `type` is open (`text`, `password`, `email`, `otp`, `tel`, `url`, `number` render natively, anything else falls back to text). |
| `{ type: "custom", slot, target? }` | Your frontend plugin fills `SignInMethodSlot` (from `@checkstack/auth-common`) and renders the whole interaction: a passkey prompt, a device-code screen, an OTP step. Render only when `context.slotId` is your own `slot`. |

An `oauth` method has no `clientFlow`: the platform derives it. A `local-credential` method has none either; the login page renders its own email and password form. A frontend that meets a flow type it does not know shows the method as unavailable instead of failing.

### Adding an OAuth or OIDC provider

Describe your provider with a `generic` definition: its endpoints, or its OIDC discovery URL. The platform runs the whole sign-in from that description. No core edit is needed.

```ts
const strategy: AuthStrategy<OidcConfig> = {
  id: "auth-acme.oidc",
  kind: "oauth",
  label: "Acme",
  config: new Versioned({ version: 1, schema: oidcConfigV1 }),
  oauth: {
    protocol: "generic",
    describe: ({ config }) => ({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      discoveryUrl: `${config.issuer}/.well-known/openid-configuration`,
      scopes: ["openid", "email", "profile"],
      mapProfile: ({ profile }) => ({ name: String(profile.name) }),
    }),
  },
  setup: ({ baseUrl }) => ({
    urls: [{ id: "callback", label: "Redirect URI", url: oauthCallbackUrl({ baseUrl, strategyId: "auth-acme.oidc" }) }],
  }),
};
```

The callback is `/api/auth/callback/<strategy id>`, and Connect on the profile page works without extra code. A provider that cannot be wired (a `describe` that throws) is reported in the log and skipped, never silent. The GitHub method that ships with Checkstack uses a provider built into the sign-in library; that shortcut is internal to the platform.

## The `auth-*` naming convention

If your plugin provides an authentication strategy (and thus needs to securely call internal identity endpoints like `upsertExternalUser`), its plugin ID **MUST** begin with the `auth-` prefix (for example `auth-custom`).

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
| `getOwnStrategyConfig` | Returns `{ config, enabled }` for the calling plugin's strategy (pass `strategyId` when the plugin registered more than one). Your plugin MUST refuse to log anyone in when `enabled` is `false`. |
| `upsertExternalUser` | Resolve or create the user for an external identity. It never links by email: an unknown identity whose email belongs to an existing user becomes a link request. Returns `{ outcome: "signed-in", userId, created, linked }`, or `{ outcome: "link-pending", linkFlowToken }` for a pending request (answer with `linkPendingResponse`, below); a denied request fails with `FORBIDDEN`. Pass `linkIntent` (a bound intent `{ token, binding }` from a Connect, see below) to link the identity to the signed-in user, and `emailIsPlaceholder: true` when you synthesized the email. Pass `createIfMissing: false` to refuse a person without an account instead of creating one, and `previousAccountIds` when an earlier version of your plugin stored this identity under other ids. A Connect never applies directory roles or profile updates. |
| `bindLinkIntent` | Bind a Connect's link intent to the browser that started it. Pass the token, your provider id and the request's `Cookie` header; returns `{ outcome: "bound", binding }` only when that browser holds the signed-in session that minted the intent, otherwise `{ outcome: "refused" }`. |
| `createSession` | Mint a session (cookies) for a resolved user id. |
| `findUserByEmail` | Look up a user id by email. |
| `reserveLoginAttempt` / `releaseLoginAttempt` | Shared per-subject failed-login throttle for strategies that verify passwords themselves. Take an attempt before you check the password, and give it back unless the password was wrong. |
| `checkLoginThrottle` / `recordLoginFailure` | The older pair. It still works, but attempts sent at the same moment can pass the limit together; use the pair above. |
| `consumeOneTimeId` | Atomically mark a one-time id (e.g. an assertion fingerprint) as used until `expiresAt`; returns `firstUse: false` for a replay. |

`getUserById` is additionally callable by `catalog`, `incident`,
`maintenance`, `notification`, `oncall` and `problems`. A typical password-verifying strategy looks like this:

```ts
// A page of another website must not choose who this browser is signed in as.
if (isForeignSignInRequest({ request: req })) {
  return redirectToAuthError({ message: "Sign in on the Checkstack login page." });
}

const { config, enabled } = await authClient.getOwnStrategyConfig();
if (!enabled) return redirectToAuthError({ message: "Sign-in with Acme is turned off." });

const { allowed } = await authClient.reserveLoginAttempt({ subject: username });
if (!allowed) return redirectToAuthError({ message: "Too many failed sign-in attempts. Please wait a few minutes and try again." });

if (!(await verifyPassword(username, password))) {
  return redirectToAuthError({ message: "Username or password is not right." });
}
// Only a wrong password counts: give the attempt back for anything else.
await authClient.releaseLoginAttempt({ subject: username });

const result = await authClient.upsertExternalUser({
  email,
  name,
  providerId: "auth-custom.directory",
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

const { setCookies } = await authClient.createSession({
  userId,
  ipAddress: resolveClientIp({ headers: req.headers, trustedProxyHops: trustedProxyHopsFromEnv() }),
  userAgent: req.headers.get("user-agent") ?? undefined,
});
const headers = new Headers();
for (const cookie of setCookies) headers.append("Set-Cookie", cookie);
return Response.json({ success: true }, { headers });
```

`linkPendingResponse` (and `isForeignSignInRequest`, `redirectToAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`) are exported by `@checkstack/auth-backend-api`. It answers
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
  providerId: "auth-custom.directory",
  cookieHeader: req.headers.get("cookie") ?? "",
});
if (bound.outcome !== "bound") {
  return redirectToAuthError({ message: LINK_INTENT_BROWSER_MISMATCH_MESSAGE });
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

## Setup page hooks: connection test, setup URLs and lifecycle

Each sign-in method has its own setup page under **Settings > Organization > Sign-in** (`/settings/sign-in/strategy/<id>`), built from your strategy's config schema (its `x-sections` become the page's sections). Optional members of `AuthStrategy` fill the rest of the page and its lifecycle:

```ts
const strategy: AuthStrategy<Config> = {
  // ...
  // "Before you start": URLs the admin registers at the identity provider,
  // and instructions that need them. Build the URLs where your flow builds
  // them, so they cannot drift. May be async.
  setup: ({ baseUrl }) => ({
    urls: [
      { id: "callback", label: "Callback URL", url: `${baseUrl}/api/auth-custom/callback` },
    ],
    instructions: `Register ${baseUrl}/api/auth-custom/callback as the redirect URI.`,
  }),
  // "Test": check a DRAFT config against the real system. The config is
  // already parsed against your schema and has its stored secrets filled in.
  testConnection: async ({ config }) => {
    try {
      await connect(config.url);
      return { ok: true, message: "Connected." };
    } catch (error) {
      return { ok: false, message: "Could not connect.", details: String(error) };
    }
  },
  // After an admin saved the method (config or enabled flag), on the pod that
  // handled the save: drop a pool or cache built from the old config.
  onConfigChanged: async () => {
    await pool.close();
  },
  // When the plugin is uninstalled and the strategy leaves the registry.
  dispose: async () => {
    await pool.close();
  },
};
```

`testConnection` backs the `auth.testStrategy` procedure (`{ id, config? }` returning `{ ok, message, details?, durationMs? }`). It uses the same access rule as `auth.updateStrategy` (`auth.strategies` manage, global). Resolve with `ok: false` for a transport or handshake failure instead of throwing, never put a secret or a directory entry in the result, and omit `test` when there is nothing to check: the page then shows no Test section. `adminInstructions` (a static `Text`) renders as markdown in **Before you start**; `setup().instructions` replaces it when it needs the instance's own URLs. A throwing `onConfigChanged` or `dispose` is logged and never fails the save or the uninstall. The built-in strategies keep their test in a separate module (`testLdapConfig`, `testSamlConfig`, `testGithubConfig`) that takes the parsed config, so a real-protocol test can call it directly; `runStrategyTest` from `@checkstack/auth-backend-api` runs a strategy's `test` the way the RPC does (draft parsed, blank secrets filled from the stored config).

## Delivering link codes

The delivery side of "Send me a code" on the account-link waiting page is a second extension point in the same package, `linkCodeChannelExtensionPoint` (the notification plugin contributes it). A provider has a stable `id`, lists the channels an account confirmed before (`listChannels`) and delivers to one (`deliver`). A channel's `kind` is an open string; its trust policy is declared, not inferred from the kind: `requiresVerifiedEmail: true` marks a channel that is only trustworthy because it is the account's verified address (the platform drops it when there is none, masks its label and is the only kind it offers an account still on an administrator-set password). A failed delivery returns `{ ok: false, code, message? }` with `code` one of `unknown-channel`, `not-configured` or `delivery-failed`. Message `title`, `body` and the action `label` are `Text`.

## See also

- [Auth error handling](/checkstack/developer-guide/security/auth-error-handling/) - `redirectToAuthError` contract for surfacing failures to the user.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - operator-facing reference for the built-in strategies your plugin sits alongside.
