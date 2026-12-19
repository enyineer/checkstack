---
title: "Dependency Architecture Linter"
description: "The ESLint rule that enforces common, frontend and backend package boundaries, and where the platform versus domain direction check lives."
---

Three checks keep package dependencies clean: an ESLint rule for the package-type boundary (`common`, `frontend`, `backend`), a CI guard for the platform-to-domain direction, and syncpack for version ranges. This page covers the first and the last; the direction guard has its own page.

## Overview

The package-type boundary is the ESLint rule `checkstack/enforce-architecture-deps` (`scripts/eslint-rules/enforce-architecture-deps.mjs`). It runs as an `error` in `bun run lint`, so a violating import shows up in your editor and fails CI. It replaces the old `validate-dependencies.ts` script, which no longer exists.

## Architecture rules

| Package type | Can import |
|--------------|------------|
| Common (`*-common`, `@checkstack/common`) | Common packages, plus `@checkstack/frontend-api` for slot and route definitions |
| Frontend (`*-frontend`, `@checkstack/frontend*`, `@checkstack/ui`) | Frontend and common packages |
| Backend (`*-backend`, `@checkstack/backend*`, `@checkstack/queue-api`) | Backend and common packages |
| Core (`@checkstack/common` itself) | Common packages |

External (non-`@checkstack/*`) packages and packages the rule cannot classify are always allowed.

> [!IMPORTANT]
> This rule only knows the three package types. Whether a platform package (auth, automation, AI, status pages, ...) may import a domain package (catalog, health checks, incidents, ...) is a different rule, enforced by `bun run check:dependency-direction`. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).

## How it works

The rule derives the importing package from the file path (`core/<name>/` or `plugins/<name>/` becomes `@checkstack/<name>`), classifies it and every `@checkstack/*` import by name suffix, and reports `Architecture violation: {{sourceType}} packages cannot import from {{depType}} packages` on the import.

## Running it

```bash
bun run lint            # ESLint, including checkstack/enforce-architecture-deps
bun run check:dependency-direction
```

## Example violations

### Common depending on backend

```json
{
  "name": "@checkstack/catalog-common",
  "dependencies": {
    "@checkstack/backend-api": "workspace:*"
  }
}
```

An import of `@checkstack/backend-api` from a file in `catalog-common` fails with "common packages cannot import from backend packages". Depend on `@checkstack/common` instead:

```json
{
  "name": "@checkstack/catalog-common",
  "dependencies": {
    "@checkstack/common": "workspace:*"
  }
}
```

### Frontend depending on backend

A file in `catalog-frontend` that imports `@checkstack/catalog-backend` fails with "frontend packages cannot import from backend packages". Import the contract from the common package instead:

```json
{
  "name": "@checkstack/catalog-frontend",
  "dependencies": {
    "@checkstack/frontend-api": "workspace:*",
    "@checkstack/catalog-common": "workspace:*",
    "@checkstack/ui": "workspace:*"
  }
}
```

### Allowed shapes

A backend package depends on `@checkstack/backend-api` and its own `*-common` package; a common package depends on `@checkstack/common`, other `*-common` packages and `zod`. Every package may use external dependencies.

## Troubleshooting

### A package is not validated

A package whose name does not end in `-common`, `-frontend` or `-backend` is classified as unknown and is not checked. Rename it to follow the convention, or extend `getPackageType()` in `scripts/eslint-rules/enforce-architecture-deps.mjs`.

After you add or remove a `@checkstack/*` dependency, run `bun run typecheck:references:generate` (see the [typecheck rule](/checkstack/developer-guide/getting-started/contributing/)).

## Version alignment (syncpack)

The architecture linter above governs *which* internal packages may depend on
each other. A separate check governs *which version range* a shared external
dependency is declared at across the workspace, so the same dependency does not
drift to several ranges in different `package.json` files. (A past regression
declared `react-router-dom` at four ranges, which resolved two router majors
into one bundle.)

This is enforced with [syncpack](https://syncpack.dev/) and configured in
[`.syncpackrc.json`](https://github.com/enyineer/checkstack/blob/main/.syncpackrc.json).
The enforced set is deliberately narrow: only the externally-shared runtime and
tooling packages that were unified are required to match. Everything else
(workspace `@checkstack/*` ranges, intentionally loose dev types like
`@types/bun: latest`, and dependencies whose cross-major upgrade is deferred to
its own issue) is ignored so the check does not churn on deliberate variance.

```bash
bun run deps:check   # syncpack lint - fails if an enforced dep diverges
bun run deps:fix     # auto-align mismatches, then run `bun install`
```

The check runs in CI as the **Deps** job in
[`pr-checks.yml`](https://github.com/enyineer/checkstack/blob/main/.github/workflows/pr-checks.yml).
To widen enforcement to another dependency, add its name to the first version
group in `.syncpackrc.json`.

## See also

- [Security maintenance](/checkstack/developer-guide/tooling/security-maintenance/) - the daily workflow that range-bumps vulnerable shared deps in lockstep across the workspace (keeping this check green) and audits the managed-override manifest.
