---
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Auth procedures now declare AI exposure: users, roles, teams, applications, strategies, registration and MCP OAuth settings, and ReBAC relation grants are available to AI agents as tools with calm descriptions and correct read/mutate/destructive effects. Secret-bearing and plumbing procedures (`createApplication`, `regenerateApplicationSecret`, `createCredentialUser`, `reloadAuth`) are explicitly excluded. `getUsers` gained optional `query` and `limit` inputs (backwards compatible).
