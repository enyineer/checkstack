---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/auth-common": minor
"@checkstack/notification-common": minor
"@checkstack/ai-common": minor
"@checkstack/auth-backend": patch
"@checkstack/backend": patch
"@checkstack/ai-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/voice-backend": patch
"@checkstack/triage-backend-api": patch
"@checkstack/catalog-backend": patch
"@checkstack/backstage-common": minor
---

The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

- A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
- A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
- Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
- Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
- A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.
