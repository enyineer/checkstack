---
title: OAuth and scopes
description: Checkstack as an OAuth Authorization Server, the access-rule scope grammar and bundles, and the narrow-only introspection model that backs the MCP server.
---

Checkstack acts as its own OAuth 2.1 Authorization Server so external tooling (such as an MCP client) can obtain a token bound to a real Checkstack principal. A token can only ever narrow what that principal could already do in the UI, and the narrowing is re-evaluated live on every call. This page covers the AS wiring, the scope grammar, and the introspect-time narrowing model.

## Checkstack as an OAuth Authorization Server

The AS is Better Auth's `mcp` plugin, built on the OAuth Provider and composed with `jwt`, enabled in `core/auth-backend`. It is off by default and turned on via an admin setting (`ai.mcp-oauth.enabled`). When enabled, the AS provides:

- Authorization code flow with PKCE, a consent screen, and Dynamic Client Registration (DCR).
- The OAuth discovery documents under the better-auth mount (`/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`).
- Its own signing keys and JWKS for the ID token. The platform keystore is untouched.

OAuth mode disables Better Auth's standalone `/api/auth/token` endpoint and JWT
response header. Clients use the OAuth 2.1 `/api/auth/oauth2/token` endpoint;
the JWT plugin remains enabled only for signing keys and ID tokens.

> [!IMPORTANT]
> Access tokens are opaque, not JWTs. The AS issues a random token string and stores its SHA-256/base64url digest, together with its granted scopes, in the `oauth_access_token` table. There is no client-side signature to verify; the resource server hashes the presented token and introspects the database row on every request.

## Scope grammar

A scope string is a fully-qualified access-rule ID, the same vocabulary the authorization middleware enforces (for example `incident.incident.read`). On top of that there is a thin umbrella layer:

- `checkstack:read` expands to every registered `*.read` rule.
- `checkstack:write` expands to every registered `*.read`, `*.operate` and `*.manage` rule. Narrowing honors level implication: a principal holding only `manage` still carries the implied `operate` and `read` rules.

Three further scopes carry the **write level** a user chose for one connection. They grant no access rules themselves (except that `checkstack:write:safe` expands like the write bundle); the platform reads them on every call, over MCP, RPC and REST alike, to cap what the call may do:

- `checkstack:write:none` - read-only.
- `checkstack:write:safe` - non-destructive (create and update, never delete or revoke).
- `checkstack:write` - everything (it doubles as the write bundle and the `all` marker).

An app that knows which rules it needs asks for those rules and for a level that stands for no rule, so its connection never holds more than it named:

- `checkstack:level:safe` - may create and update with the rules it names, never delete or revoke.
- `checkstack:level:all` - may also delete with them.

```text
openid offline_access checkstack:read checkstack:level:safe catalog.system.manage
```

Ask for both levels to let the person choose on the consent page; the weaker one is preselected. A rule scope without a level reads only. Discovery does not advertise these two, because MCP clients request everything that is advertised.

A client is granted exactly one level (plus its rule scopes). A token without a level is read-only. The consent endpoint refuses an approval that names no scopes, or that grants an `operate` or `manage` rule without a level that allows changes. The level is always capped at the admin ceiling. See [MCP server](/checkstack/developer-guide/ai/mcp-server/) for how the choice and the ceiling combine.

Bundles are expanded from the live access-rule catalog before any intersection, so a bundle can only ever narrow. They never drift, because they are derived from the catalog rather than a hand-maintained list.

```ts
import { narrowScopes, SCOPE_BUNDLE } from "@checkstack/auth-backend";

// checkstack:write granted, but the principal only holds incident.read:
narrowScopes({
  requested: [SCOPE_BUNDLE.write],
  principalRules: ["incident.incident.read"],
  catalog: ["incident.incident.read", "incident.incident.manage"],
});
// => ["incident.incident.read"]   (manage is dropped — the principal lacks it)
```

## The narrow-only model (introspect-time)

The single locked invariant is that a token can only narrow a principal, never widen it. The narrowing runs at the resource server, not at token-mint time, because opaque tokens carry no embeddable claims:

1. A request arrives with `Authorization: Bearer <opaque>`.
2. The token is hashed and introspected against the `oauth_access_token` table (a lookup plus explicit expiry and revocation checks), yielding the bound user id and the granted scopes.
3. The bound user is enriched to their current, live access rules and team memberships, exactly as a UI session would be.
4. The granted scopes (bundles expanded) are intersected with those live rules. The result is the principal's `accessRules` for this request.

```text
narrowed = expandBundles(grantedScopes) ∩ effectiveRules(liveRules)
```

Because this runs live on every call:

- A rule the principal has since lost is dropped on the very next call. There is no stale, frozen-claim window.
- An admin (`*`) can mint a token for any granted rule, but the token carries the concrete expanded set, never the bare `*` wildcard, so a leaked admin token is not a god-token.

The authorization middleware remains the single enforcement point. The OAuth branch only produces a narrowed principal; every handler re-checks authorization against it exactly as for any other caller.

## What the middleware checks for a token

A user can also reach a resource through a team role, and team roles are looked up by user id. The middleware therefore applies the token's limits to every call before it looks at any rule or team:

- **Scope.** Every access rule of the procedure must be covered by the granted scopes. A team role on an object counts only when the token was granted the rule for that type and action (`catalog.system.manage` to change a system through a team). `context.auth` in a handler applies the same limit.
- **Write level.** The effect in the procedure's contract (`read`, `mutate`, `destructive`) must be within the lower of the connection's choice and the admin ceiling. If the ceiling cannot be read, the token may only read.
- **Interactive-only procedures.** A procedure that declares `interactiveOnly: true` refuses every delegated credential, a [personal access token](/checkstack/user-guide/reference/personal-access-tokens/) included. Declare it on what outlives the token that made the call: sign-in credentials, the contact address, delivery channels, sessions, tokens and team membership. Declare it as well on a read that shows how the person signs in, such as the list of their sessions.

```ts
revokeMySession: proc({
  operationType: "mutation",
  userType: "user",
  access: [],
  interactiveOnly: true,
  // ...docs, ai
})
```

If your plugin looks up team grants through a service client instead of `context.auth`, call `credentialCoversRule({ user, rule })` from `@checkstack/backend-api` first. An HTTP handler outside the RPC router calls `credentialAllowsEffect({ user, effect })` before it writes. Applications and services act for themselves and are not limited by either.

## Dynamic Client Registration and rate-limiting

DCR (`POST /api/auth/oauth2/register`) is gated by `ai.mcp-oauth.allowDynamicClientRegistration`. When open, it is throttled per client IP by a shared-Postgres fixed-window counter (the `ai_rate_limit` table), so the cap holds across all pods. An in-memory per-pod limiter would let N pods each allow the cap, defeating the limit; the Postgres counter is therefore locked as the implementation.

```ts
import { checkRateLimit } from "@checkstack/auth-backend";

const result = await checkRateLimit({
  db,
  key: `dcr:${clientIp}`,
  max: 5,
  windowSeconds: 3600,
});
if (!result.allowed) {
  // respond 429
}
```

## Migration behavior

The Better Auth 1.7 migration creates the OAuth Provider schema and preserves the pre-1.7 `oidcProvider` tables under `*_legacy` names. The old tables use a different token and scope format, so their clients, consents, and tokens are not imported into the new tables. Existing OAuth clients must be registered again and users must authorize them again after the upgrade.

## Admin settings

Admins set the **Most an AI tool may change** (`none`, `non-destructive` or `all`, see the [MCP server](/checkstack/developer-guide/ai/mcp-server/) page) in **Settings > Organization > AI tools** (`/settings/ai-tools`). It is the most any connection may change; the user picks the level for each connection on the consent screen, defaulting to read-only. The page is shown only to callers holding `auth.strategies.manage`, the same rule that gates the `getMcpOAuthSettings` / `setMcpOAuthSettings` RPCs behind it. Saving reloads the auth configuration so the plugins enable or disable accordingly, and the page shows the MCP endpoint URL plus per-client setup (Claude Code, opencode, Codex, VS Code, the Claude apps). The same setup is shown to every signed-in user on the Profile page (the **Connect an AI tool** card), backed by `getMcpConnectionInfo`: a `userType: "user"` query with no access rule that returns `{ enabled, writeToolsCeiling }`, so users who are not admins can connect their own agent without seeing the admin settings. The client snippets come from `buildMcpClientSetups` in `core/auth-frontend/src/components/mcp-settings.logic.ts`. The field help text comes from `MCP_OAUTH_SETTING_DESCRIPTIONS` in `@checkstack/auth-common`, which the persisted `ai.mcp-oauth` config schema also uses, so the two cannot drift.

```ts
import { mcpOAuthSettingsSchema, type McpOAuthSettings } from "@checkstack/auth-common";

const settings: McpOAuthSettings = mcpOAuthSettingsSchema.parse({
  enabled: true,
  allowDynamicClientRegistration: true,
  dcrRateLimitMax: 5,
  dcrRateLimitWindowSeconds: 3600,
  writeTools: "all",
});
await authClient.setMcpOAuthSettings(settings);
```

## Discovery and client compatibility

MCP clients discover the authorization server from the origin root, not from the `/api/auth` mount, so the wiring below is what makes a stock client (Claude Code, Claude Desktop, Cursor, any MCP SDK client) work without manual configuration:

- **Root discovery documents.** auth-backend registers `oauth-protected-resource`, `oauth-authorization-server`, and `openid-configuration` through `RpcService.registerWellKnownHandler`, which forwards `/.well-known/<name>` and its path-suffixed variants unchanged to better-auth. The OAuth provider and MCP plugins answer them from their `onRequest` hooks. While the MCP server is disabled these answer `404`. An unregistered `/.well-known/*` path is a JSON `404`, never the SPA's HTML.
- **The 401 challenge.** The MCP endpoint answers every unauthenticated request with `WWW-Authenticate: Bearer resource_metadata="..."` (see the [MCP server](/checkstack/developer-guide/ai/mcp-server/) page).
- **Loopback redirects.** CLI clients register an RFC 8252 loopback redirect (`http://127.0.0.1:<port>/callback`) and omit `application_type`. The provider runs with `clientRegistrationDefaultApplicationType: "infer"`, so such a registration is treated as a native client instead of being rejected under the OIDC `web` default. A client that sends `application_type` is never overridden.
- **Advertised scopes.** Discovery advertises only the identity scopes, the read bundle and the three write-level markers (`checkstack:read`, `checkstack:write:none`, `checkstack:write:safe`, `checkstack:write`). Every access-rule id stays a valid scope a client may request explicitly, but clients request what discovery advertises, and advertising every rule produced a consent screen with about a hundred entries.
- **Login and consent.** When the provider sends the browser to `/auth/login` or `/auth/oauth-consent`, the page URL carries the signed authorization query (`sig`). The frontend auth client includes `oauthProviderClient()`, which hands that query back as `oauth_query` on the sign-in and consent POSTs, so the server resumes the authorization and answers `{ redirect: true, url }`, which the page follows. The consent page shows the client's registered `client_name` next to its id, and lets the user pick the write level for the connection from the levels at or below the ceiling (default `none`). The choice is returned as the granted `scope` and stored on the consent and token rows, so the MCP server can enforce it.

- **Disabling revokes use, not rows.** While `ai.mcp-oauth.enabled` is off, the auth strategy skips the OAuth bearer branch entirely, so already-issued tokens authenticate nothing (the MCP endpoint answers `401`). The flag is set from the shared config on every auth rebuild, so it follows the same cross-pod reload as the plugins.

The options are built by `buildMcpProviderOptions` (`core/auth-backend/src/mcp-provider-options.ts`), whose tests pin this policy.

## Related

The narrowed principal this page produces is consumed by the [MCP server](/checkstack/developer-guide/ai/mcp-server/) and filtered by the [tool registry](/checkstack/developer-guide/ai/tool-registry/) resolver. The narrow-only invariant is a named hardening assertion (it can never widen a principal) backed by a property/fuzz test in `core/auth-backend/src/scope-narrowing.test.ts`, and the DCR throttle is verified cross-pod in `core/auth-backend/src/dcr-ratelimit.it.test.ts`. See the [AI platform overview](/checkstack/developer-guide/ai/) for the full security model.
