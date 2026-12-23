---
"@checkstack/test-utils-frontend": patch
---

`asPersona` and `expectRoutePersonas` work before the page opened anything. Without `test.use({ persona })` they failed with "Persona fixtures need a baseURL" on a fresh page, so `bun run test:e2e` failed in every newly scaffolded plugin.
