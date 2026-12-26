---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/frontend": minor
"@checkstack/scripts": minor
"@checkstack/dev-server": minor
"@checkstack/drizzle-helper": minor
"create-checkstack-plugin": minor
---

Single-package plugins: `checkstack.type: "plugin"` is ONE npm package whose `common`, `backend` and `frontend` parts live under `src/` and are exposed as the `./common`, `./backend` and `./frontend` entry points. The three-package form stays supported.

- `@checkstack/common`: `installPackageMetadataSchema` accepts the `plugin` type (requires the three `exports`, rejects `checkstack.bundle`); new pure helpers (`PLUGIN_PARTS`, `backendEntryFile`, `frontendEntryFile`, `hasBackendPart`, `hasFrontendPart`).
- `@checkstack/backend`: the loader imports a plugin's `./backend` entry point and the frontend asset route serves its built remote; one `plugins` row carries both, so no migration is needed and installed three-package plugins keep loading.
- `@checkstack/frontend`: in-monorepo single-package plugins are discovered.
- `@checkstack/scripts`: `doctor` audits the three parts of one package (new `layering` check), `plugin-pack` builds the frontend remote and writes one tarball to `.checkstack/pack/`, `bun run create --single`, and the single-package templates.
- `@checkstack/dev-server`: `checkstack-dev` runs a single-package plugin with backend and frontend hot reload and co-loads its dependencies.
- `@checkstack/drizzle-helper`: `checkstack-migrate-generate` reads `src/backend/schema.ts` of a single-package plugin.
- `create-checkstack-plugin`: scaffolds one package by default; `--packages` scaffolds the three-package form.
