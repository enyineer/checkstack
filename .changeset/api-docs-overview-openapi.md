---
"@checkstack/api-docs-common": patch
---

Fix `/api/openapi.json` answering HTTP 500 ("Failed to generate OpenAPI specification"). `api-docs.getOverview` declared `.input(z.void())`; its `ai.effect: "read"` makes it a GET, and the OpenAPI generator rejects a GET whose input schema is not an object, which failed the whole document. The procedure now declares no input, like the other no-input reads. A regression test generates the document from the real api-docs contract.
