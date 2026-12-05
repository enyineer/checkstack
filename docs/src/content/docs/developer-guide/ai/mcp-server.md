---
title: MCP server
description: The read-only Checkstack MCP server over Streamable HTTP, its tool surface, the OAuth auth flow, and how the model is kept from bypassing authorization.
---

Checkstack exposes a Model Context Protocol (MCP) server so external tooling can call the same read-only tools the in-app agent uses. The server speaks Streamable HTTP (not the deprecated HTTP+SSE transport) and is mounted at `/api/ai/mcp`. Every tool call is authorized as the narrowed OAuth principal, server-side, so the model can never reach a tool its token does not allow.

## Transport and discovery

The endpoint is a JSON-RPC 2.0 handler over HTTP POST. It implements the read-only surface:

- `initialize` requires a valid bearer token like every other method, then negotiates and returns the protocol version and mints a session id (`Mcp-Session-Id` response header). When the client sends a supported `protocolVersion` in its `initialize` params, the server echoes it back; otherwise it answers with its own (`2025-06-18`).
- `tools/list` returns the tools the authenticated principal may call. Each descriptor carries `inputSchema`, and `outputSchema` when the tool declares an **object** output shape, so a client can reason about a tool's result before calling it. MCP requires `outputSchema` to be an object schema, and the official MCP SDK rejects the whole `tools/list` response otherwise, so a tool whose output is an array or a primitive is listed without one.
- `tools/call` invokes a tool and returns its result as a text content block, plus `structuredContent` for tools that declare an object output schema.

### Unauthenticated requests get an OAuth challenge

Any request without a valid token (`initialize` included) is answered with HTTP `401` and a `WWW-Authenticate` challenge that points at the protected-resource metadata, as the MCP authorization spec and RFC 9728 require:

```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://your-checkstack/.well-known/oauth-protected-resource/api/ai/mcp"
```

This header is how an MCP client (Claude Code, Claude Desktop, any MCP SDK client) finds the authorization server and starts the OAuth flow. The URL is derived from `BASE_URL`.

### Session lifecycle is enforced

The `Mcp-Session-Id` minted by `initialize` is **required** on every subsequent request (`tools/list`, `tools/call`, `notifications/initialized`): the client must echo it back in the `Mcp-Session-Id` header. A request that omits it, or carries a session id this pod did not mint, is refused with HTTP `404` and JSON-RPC error `-32000`. A cross-site request (a browser `Origin` whose host differs from the endpoint's) is refused with `403` before any work; normal server-to-server clients omit `Origin` and are unaffected.

OAuth discovery documents are served at the origin root and registration under the better-auth mount (see [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/)):

- `/.well-known/oauth-protected-resource/api/ai/mcp` (RFC 9728 protected-resource metadata)
- `/.well-known/oauth-authorization-server/api/auth` (RFC 8414 authorization-server metadata)
- `/api/auth/.well-known/openid-configuration` (OIDC discovery)
- `/api/auth/oauth2/register` (Dynamic Client Registration)

## Auth flow

A client obtains an opaque OAuth access token (via the authorization code flow, after consent), then calls the MCP endpoint with `Authorization: Bearer <token>`. On every request:

1. The token is introspected and narrowed to a live principal (the narrow-only model).
2. `tools/list` is filtered by the resolver, so the client only ever sees tools the principal may call.
3. `tools/call` re-enters the live router as that principal, forwarding the same bearer token, so the handler re-checks authorization. The resolver gate also refuses an out-of-scope tool before re-entry.

> [!IMPORTANT]
> Authorization is enforced in the handler, never by the model. The model is treated as an untrusted caller that happens to be good at picking arguments. A `tools/call` for a tool outside the token's scopes is refused server-side, not merely hidden from `tools/list`.

### Read-only is structural

A bare `tools/call` may only ever run a `read`-effect tool. The handler checks the resolved tool's effect after the access gate: a `mutate` or `destructive` tool is refused with a 403 (JSON-RPC error) and the live router is never re-entered. Mutating tools are also excluded from `tools/list`, so the model never sees a tool it could only ever be refused. Mutating and destructive tools reach MCP only through the two-step [propose and apply](/checkstack/developer-guide/ai/propose-apply/) flow, where the single-use proposal token is the consent gate. This makes the read-only-over-MCP guarantee a property of the handler, independent of which tools happen to be registered.

## The read-only tool surface

The Phase 2 surface is the projected read-only tools: `incident.list`, `healthcheck.status`, and `anomaly.list`. Each is a projection of an existing oRPC read procedure, so its input schema and access rules come straight from the source procedure and never drift.

## Connecting a client

An admin first enables the server in **Settings -> Authentication -> MCP Server**. Point any MCP client that supports OAuth and Streamable HTTP at the endpoint, for example Claude Code:

```bash
claude mcp add --transport http checkstack https://your-checkstack/api/ai/mcp
```

The manual protocol walk-through, for debugging:

```bash
# 1. Discover the authorization server.
curl https://your-checkstack/.well-known/oauth-protected-resource/api/ai/mcp

# 2. After the OAuth flow yields a token, initialize a session and capture the
#    minted Mcp-Session-Id (returned as a response header). Every later request
#    must echo it back, or the server refuses with 404 / JSON-RPC -32000.
SESSION=$(curl -sD - -o /dev/null -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize"}' \
  | grep -i '^mcp-session-id:' | tr -d '\r' | awk '{print $2}')

# 3. List tools (echo the session id).
curl -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "mcp-session-id: $SESSION" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 4. Call a read-only tool (echo the session id).
curl -X POST https://your-checkstack/api/ai/mcp \
  -H "authorization: Bearer $TOKEN" \
  -H "mcp-session-id: $SESSION" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"incident.list","arguments":{}}}'
```

## Token lifetimes and revocation

Lifetimes come from the `ai.mcp-oauth` config (`accessTokenTtlSeconds`, default 3600, bounds 300 to 86400; `refreshTokenTtlSeconds`, default 2592000, bounds 3600 to 31536000) and are passed to Better Auth's provider by `buildMcpProviderOptions` as `accessTokenExpiresIn` / `refreshTokenExpiresIn`. Refresh tokens rotate, so the refresh lifetime is sliding.

Better Auth's `/oauth2/delete-consent` only deletes the consent row: issued access and refresh tokens keep working, and the refresh grant does not re-check consent. Revocation therefore goes through the auth plugin's session procedures, which delete the consent AND the client's tokens in one transaction:

```ts
// core/auth-common: self-service, always scoped to the caller
listMySessions: proc({ operationType: "query", userType: "user", access: [] })
revokeMySession: proc({ ... }).input(z.object({
  kind: z.enum(["browser", "oauth-client"]),
  id: z.string(), // session id or OAuth client_id
}))
revokeAllMyOtherSessions: proc({ ... }).input(z.object({
  includeOAuthClients: z.boolean().default(true),
}))
// admin: listUserSessions / revokeUserSession / revokeAllUserSessions
// (auth.users.manage), listOAuthClients / deleteOAuthClient (auth.strategies.manage)
```

Revoking a browser session also deletes the OAuth tokens bound to it, mirroring Better Auth's own sign-out cleanup (which only runs when Better Auth deletes the session itself): every access token issued in the session and every refresh token without `offline_access`. An `offline_access` grant outlives the session by design and stays listed as a connected app; "sign out everywhere" revokes it too.

## State and scale

The only pod-local state is the live MCP connection registry, which tracks connections terminated on this pod for bookkeeping. It is never a source of truth: a principal's rights are re-derived from the durable OAuth token on every request, and the rate-limit counters and token state live in shared Postgres. So any pod answers the same way for the same token. A revoked token is a deleted row, so the next introspection on any pod fails.

Browser sessions are the one cached path: Better Auth serves a session from a signed cookie cache for up to 5 minutes without reading the database. Revoking a browser session therefore also writes a `revoked-session:<id>` marker to the shared auth cache (TTL: cookie-cache lifetime plus a minute), and request authentication rejects a session that carries one. Cross-pod correctness of that marker relies on a distributed cache backend (Redis), like every other auth cache entry; on the in-memory backend a cookie-cached session can survive revocation on another pod for at most 5 minutes. The behaviour is pinned by `core/auth-backend/src/account-sessions.it.test.ts`, which simulates two pods against one Postgres and runs Better Auth's real refresh grant.

## Related

The MCP server resolves its tools through the [tool registry](/checkstack/developer-guide/ai/tool-registry/), authenticates via [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/), runs mutating tools only through [propose and apply](/checkstack/developer-guide/ai/propose-apply/), and shares its spine with the [internal chat](/checkstack/developer-guide/ai/chat/). The wire behaviour (initialize / tools-list / tools-call, an out-of-scope tool refused with 403 without re-entering the router, and a mutating tool refused by the structural effect-gate) is exercised by `core/ai-backend/src/mcp/server.test.ts` and the env-gated `core/ai-backend/src/mcp/mcp-conformance.it.test.ts`. See the [AI platform overview](/checkstack/developer-guide/ai/) for the full security model.
