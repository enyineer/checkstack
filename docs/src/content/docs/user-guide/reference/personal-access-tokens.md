---
title: "API tokens"
description: "Create, use and revoke personal access tokens that act as you on the Checkstack API and MCP endpoint, with your own permissions."
---

A personal access token (PAT) lets a script, a CI job or an MCP client call Checkstack as you. It carries exactly your permissions at the moment of each request, never more, and it stops working when it expires or when you revoke it. Use a PAT for personal automation; use an [API key (External Application)](/checkstack/user-guide/reference/api-keys/) for a shared, non-human identity with its own roles.

## Create a token

1. Open **Settings > Personal > API tokens**.
2. Click **New token**, enter a name that says where it is used (for example `laptop-cli`) and pick a lifetime (1 to 365 days, default 90).
3. Copy the token. It is shown once and cannot be retrieved again.

Every token expires; there is no "never expires" option. You can hold up to 50 active tokens.

## Use a token

Send the token as a bearer credential:

```bash
curl -H "Authorization: Bearer ckpat_<id>_<secret>" \
  https://checkstack.example.com/api/catalog/listSystems
```

The same header works on the MCP endpoint, so an MCP client that supports a static bearer header can connect with a PAT instead of the OAuth flow. Tokens are accepted even while OAuth for MCP clients is turned off.

## Security model

| Property | Behavior |
| --- | --- |
| Permissions | The token resolves your roles, access rules and teams live on every request. If an admin removes a role from you, every token you own loses it on the next request. |
| Cannot exceed the owner | A token has no scopes of its own and can never hold a permission you do not hold. |
| Storage | Only a SHA-256 hash of the 256-bit secret is stored. Lists show a short prefix (`ckpat_` plus the first characters of the id) so you can tell tokens apart. |
| Expiry and revocation | An expired or revoked token is rejected even with the right secret. Revocation takes effect on the next request. |
| Only in your own session | A token (a PAT or an OAuth token) cannot list, create or revoke tokens, change your name or email address, see or end your sessions, link sign-in methods, change where you or a team are notified, change who is in a team, apply a Backstage team sync or confirm Backstage identity matches, or create users and applications. The request is refused with `403`. Sign in to Checkstack to do these. |
| Agents | The AI assistant you use while signed in can list and revoke your tokens, but it can never create one. |
| Last used | `lastUsedAt` is updated at most once a minute per token. |

> [!WARNING]
> A token is as powerful as your account. Do not paste tokens into chats, tickets or source control. Revoke a token as soon as you suspect it leaked.

## Revoke a token

Open **Settings > Personal > API tokens** and click **Revoke** next to the token. Revoking is immediate and cannot be undone; create a new token if you still need access.

> [!NOTE]
> A script that adds or removes team members needs an [API key (External Application)](/checkstack/user-guide/reference/api-keys/) with the right role, not a personal access token.

## Audit events

Creating and revoking a token emits the `auth.personal-access-token.changed` hook with the token id, owner id, name, prefix and expiry (never the token or its hash), and writes a log line. Plugins can subscribe to the hook to forward the event to an audit sink.

## API

| Procedure | Purpose |
| --- | --- |
| `auth.createPersonalAccessToken` | `{ name, expiresInDays? }` -> `{ token, personalAccessToken }` |
| `auth.listPersonalAccessTokens` | Your own tokens: `{ tokens: [{ id, name, prefix, createdAt, expiresAt, lastUsedAt, revokedAt, status }] }` |
| `auth.revokePersonalAccessToken` | `{ id }` -> `{ revoked }`; an id of another user's token matches nothing |
