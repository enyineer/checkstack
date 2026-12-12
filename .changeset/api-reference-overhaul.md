---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/api-docs-common": minor
"@checkstack/api-docs-backend": minor
"@checkstack/api-docs-frontend": minor
---

Overhaul the API reference. Procedures gain an optional structured `docs` meta (summary, description, side effects, notes, errors, idempotency) shared by OpenAPI, the reference page, the SDK JSDoc and AI tools. A new `api-docs-backend` serves `getOverview`, `searchEndpoints` and `getEndpoint` (also exposed as AI tools with a `building-integrations` guidance section). The page gets a schema viewer (tree, example, raw JSON Schema), curl/fetch/SDK snippets with the real base URL, search and filters including a team-aware "my access" verdict, and a guarded Try it. `check:api-docs` fails CI when a procedure has no summary.
