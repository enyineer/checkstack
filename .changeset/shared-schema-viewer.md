---
"@checkstack/common": minor
"@checkstack/ui": minor
"@checkstack/api-docs-common": minor
"@checkstack/api-docs-frontend": patch
---

The JSON Schema tree builder (`buildSchemaTree`, `schemaToExample`, `parseJsonSchema`, ...) moves from `@checkstack/api-docs-common` to `@checkstack/common`, and the schema viewer (`SchemaViewer`, `SchemaTree`) moves to `@checkstack/ui`, so the API reference and the GitOps Kind registry share one viewer. Schema nodes can carry an `x-added-by` badge.
