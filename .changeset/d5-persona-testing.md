---
"@checkstack/common": minor
"@checkstack/test-utils-frontend": minor
"@checkstack/scripts": minor
---

Persona testing for plugin authors.

`@checkstack/test-utils-frontend`:
- `expectGateMatrix` / `buildGateMatrix` / `diffGateMatrix` evaluate every route gate of a plugin (its own routes and the ones synthesized from its settings pages and sections) for each dev persona (`admin`, `editor`, `viewer`, `guest`) without a browser, and assert which persona may open which page and see which sidebar entry. A mismatch lists every difference with the actual matrix.
- `@checkstack/test-utils-frontend/playwright` now exports a `test` with a `persona` option (default `admin`) that signs the browser context in through the real dev-auth cookie before navigation, `asPersona` to switch mid-test, and `expectRoutePersonas` to visit each route as each persona and assert visible vs forbidden. `@playwright/test` is an optional peer dependency. `createPlaywrightConfig` also matches `*.e2e.ts` test files.

`@checkstack/common`: `devPersonaPrincipal` derives the gate facts (`GatePrincipal`) of a dev persona from the same seed `checkstack-dev` writes.

`@checkstack/scripts`: the frontend and single-package scaffolds ship a gate-matrix unit test (`gates.test.ts` over `route-audiences.ts`) and a persona e2e example (`e2e/personas.e2e.ts`).
