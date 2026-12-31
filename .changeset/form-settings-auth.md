---
"@checkstack/auth-common": minor
"@checkstack/auth-frontend": minor
---

The MCP server settings are rendered by `SettingsForm` from the `mcpOAuthSettings` schema: sections for the server, client registration and tokens, labelled write-tool policies, and duration inputs for the token lifetimes and the registration rate-limit window. Stored values are unchanged. The MCP section deep links now point at `allowDynamicClientRegistration` and `writeTools`.
