---
"@checkstack/test-utils-backend": patch
---

Prefix the unused `pluginMetadata` parameter of `sendToAuthorizedUsers` in the mock signal service so a plugin that compiles it under the frontend tsconfig (a single-package plugin) typechecks.
