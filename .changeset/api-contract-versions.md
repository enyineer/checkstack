---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/backend-api": minor
"@checkstack/frontend": minor
"@checkstack/ai-backend": minor
"@checkstack/api-docs-frontend": minor
---

Per-plugin API contract versions. Every plugin contract now carries its own version (default `1`, declared as `apiVersion` on the plugin metadata or `{ version }` on a second `createClientDefinition` / `rpc.registerRouter`) and is served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...`. The unversioned `/api/<pluginId>/...` and `/rest/<pluginId>/...` paths are a permanent alias of v1, so every existing client, 0.x URL and OAuth redirect URI keeps working. An unknown version returns a 404 that lists the versions the plugin serves.

- OpenAPI (`/api/openapi.json`) is one document with versioned paths and `deprecated: true` flags.
- The frontend client, backend `rpcClient.forPlugin`, the generated SDK and the AI/MCP tool calls address the versioned path of the contract they were built against.
- New `meta.deprecated` on procedures, surfaced in OpenAPI, the SDK (JSDoc `@deprecated`), the API docs page and AI tool descriptions.
- New `check:api-stability` / `generate:api-snapshots` guard (`api-snapshots/`) that fails when a procedure is removed or an incompatible schema change lands inside an existing contract version.
- New policy page `developer-guide/architecture/api-versioning` and rule `.claude/rules/api-stability.md`; changesets are major-bump after 1.0.
