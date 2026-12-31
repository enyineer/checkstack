---
"@checkstack/backend-api": minor
"@checkstack/test-utils-backend": patch
"@checkstack/scripts": patch
---

Move the registration-recording proxy to `@checkstack/backend-api/recording-proxy`, so both `checkstack-scripts doctor` and `createTestPlugin` use one copy without a package cycle. Scaffolded common and frontend packages get a `test` script.
