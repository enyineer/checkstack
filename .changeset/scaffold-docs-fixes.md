---
"@checkstack/scripts": patch
"@checkstack/test-utils-backend": patch
---

Scaffolded plugins ignore `.checkstack/` (the dev server's embedded database and `plugin-pack` output), their README describes the embedded dev database instead of a local Postgres on 5432, and the contract comments describe the `{ procedure }` route gate instead of the removed `manageCapability`. `createTestPlugin` hands a plugin that declares a `schema` its `database` init argument, as the host does.
