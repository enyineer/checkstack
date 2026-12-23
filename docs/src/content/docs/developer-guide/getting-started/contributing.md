---
title: "Contributing to Checkstack"
description: "Set up the monorepo, scaffold a plugin, run the checks CI runs, write a changeset and open a pull request."
---

This guide takes you from a fresh clone to a pull request: how to run the monorepo locally, scaffold a plugin, which commands to run before you push, and the conventions reviewers check. To build a plugin step by step, follow the [first plugin tutorial](/checkstack/developer-guide/getting-started/first-plugin/). To find where a particular kind of contribution plugs in, see [How to contribute to each extension point](/checkstack/developer-guide/reference/how-to-contribute/).

## Prerequisites

- **Bun**, the package manager, script runner and test runner
- **Docker**, which `bun run dev` uses to start the development dependencies (PostgreSQL and Redis from `docker-compose-dev.yml`)
- **Node.js** at the version in `.node-version`, for some tooling
- **Git**

## Fork and clone

```bash
# Fork the repository on GitHub, then clone your fork
git clone https://github.com/YOUR_USERNAME/checkstack.git
cd checkstack
bun install
cp .env.example .env
```

`.env.example` sets `DATABASE_URL` for the PostgreSQL container from `docker-compose-dev.yml` and a development-only `ENCRYPTION_MASTER_KEY`; replace the key before you expose an instance.

## Run the development instance

```bash
bun run dev
```

`bun run dev` opens the developer cockpit. Press `1` to start the dev instance (dependencies, backend and frontend), or `2` for PR preview (see [Cockpit and PR preview](/checkstack/developer-guide/tooling/cockpit-pr-preview/)). To run the dev instance without the cockpit, use `bun run dev:plain`.

The application is available at:

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3000`

## Project structure

```text
checkstack/
├── core/         # Platform packages: backend, frontend, the *-api packages,
│                 # common, ui, scripts, and the core feature plugins
│                 # (catalog, healthcheck, incident, ...)
├── plugins/      # Optional plugins: strategies, collectors, integrations
├── docs/         # This documentation site (Astro Starlight)
└── scripts/      # Repository checks and generators
```

[Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/) explains what belongs in `core/` and in `plugins/`, and the package types.

## Commands you will use

```bash
# Development
bun run dev              # Developer cockpit (dev instance + PR preview)
bun run dev:plain        # Dev deps + backend + frontend, no cockpit

# Scaffolding
bun run create           # Scaffold a plugin (see below)

# The three checks to run before you push
bun run lint
bun run typecheck
bun run test             # unit suite; never bare `bun test`

# Everything CI checks, in one command
bun run check            # typecheck references, SDK, migrations, docs index,
                         # IA, access gates, dependency direction, AI exposure,
                         # API stability, changesets and more
bun run generate         # regenerate every checked-in generated file

# Dependencies and database
bun run deps:check       # unified external deps share one range (CI "Deps" check)
bun run deps:fix         # align mismatched ranges, then `bun install`
bun run migrate:generate # generate migrations for every backend package
```

`bun run test path/to/file.test.ts` runs a file or name pattern through the same harness. Always use `bun run test`: a bare `bun test` also globs in the integration lane (`*.it.test.ts`) and the Playwright specs, which need live services, and reports failures that have nothing to do with your change.

Migrations are append-only and applied automatically on startup. See [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

## Create a plugin

### Choose the shape

A plugin is up to three packages: `-common` (contract, access rules, routes, schemas), `-backend` and `-frontend`. Most plugins have all three. The same plugin can also be a single package with `--single`.

### Scaffold

`bun run create` scaffolds the packages, writes one root changeset and refreshes the TypeScript references:

```bash
# Three packages in plugins/
bun run create myplugin --kind full --location plugins --yes

# One package that exports ./common, ./backend and ./frontend
bun run create myplugin --single --location plugins --yes

bun install
bun run generate   # adds the plugin to the SDK, the docs and the recorded ids
```

`bun run generate` also writes the new access rules, routes and extension ids into the records that keep persisted ids stable (`generate:baselines`). It only ever adds; an entry that changed or disappeared is left for you to decide about, and the test names it.

To start from a working example of a kind of plugin (a health-check strategy, a notification channel, a storage adapter, a widget), pass `--family <id>`; see [Start from a plugin family](/checkstack/developer-guide/getting-started/plugin-families/).

Omit the flags to be prompted. Pass `--kind backend|frontend|common|backend-api|node|react` for a single package of one kind (`backend-api` is the contract package other plugins' backends depend on; `--with-backend-api` adds it to a full plugin or a backend), and `--location core` for a platform package. The scaffold passes `lint`, `typecheck`, `test`, `doctor` and, after `bun run generate`, `bun run check` as it is; CI proves it for every kind of plugin. A plugin the image ships in a fixed list (notification channels, speech engines, public status-page renderers) is added to that list and its guard test when it is ready to ship.

### Implement

- [Backend plugin development](/checkstack/developer-guide/backend/plugins/)
- [Frontend plugin development](/checkstack/developer-guide/frontend/plugins/)
- [Common plugin guidelines](/checkstack/developer-guide/common/plugins/)
- [Monorepo tooling](/checkstack/developer-guide/getting-started/monorepo-tooling/)

### Test

```bash
# Unit tests for one package
bun run test plugins/myplugin-backend
```

The backend scaffold tests through `createTestPlugin` and `callRouterError` from `@checkstack/test-utils-backend`, and the frontend scaffold through `renderPlugin` and the gate matrix from `@checkstack/test-utils-frontend`:

```ts
import { describe, it, expect } from "bun:test";
import { createTestPlugin } from "@checkstack/test-utils-backend";
import myfeatureBackend from "./index";

describe("myfeature backend", () => {
  it("registers one router", async () => {
    const t = createTestPlugin({ plugin: myfeatureBackend });
    await t.init();
    expect(t.routers).toHaveLength(1);
  });
});
```

Test-driven development is the rule: new code ships with tests, except for tiny utilities. Cover error cases, and test authorization for each kind of caller. The integration lane (`*.it.test.ts`, real Postgres and Redis) runs only on purpose:

```bash
CHECKSTACK_IT=1 bun test plugins/myplugin-backend/src/foo.it.test.ts
```

See [Backend test utilities](/checkstack/developer-guide/testing/backend-utilities/), [Frontend testing](/checkstack/developer-guide/testing/frontend-testing/) and the [integration test lane](/checkstack/developer-guide/testing/integration-lane/).

### Document

A plugin that others install needs a README that says what it does, how to configure it and what it exposes. A change to a public API, contract, slot or extension point needs a page update under `docs/src/content/docs/` in the same pull request.

## Code style

- Use TypeScript everywhere, extend the shared configurations from `@checkstack/tsconfig`, and avoid `any`: use `unknown` and narrow it. Validate data with `zod` schemas.
- Functions take a typed object argument and destructure it, rather than positional arguments.
- Keep code modular. Name files in kebab-case, classes and types in PascalCase, functions in camelCase and constants in UPPER_SNAKE_CASE.
- Comment why, not what, and use JSDoc on public APIs.
- A card-like container declares its own opaque background.

### TypeScript project references

`bun run typecheck` runs a single `tsgo -b` from the repo root over project references between every workspace package. The references are generated from `package.json` dependencies and are never edited by hand.

| Script | When to run |
|--------|-------------|
| `bun run typecheck` | Always. It first checks that the references are current. |
| `bun run typecheck:references:generate` | After you add or remove a `@checkstack/*` workspace dependency, add a package, or remove one. `bun run create` does this for you. |
| `bun run typecheck:references:check` | A dry run that CI uses to detect drift. |
| `bun run typecheck:clean` | Almost never: it wipes `.tsbuild/` and forces a cold rebuild. |

## Submitting changes

### Create a branch

```bash
git checkout -b feature/my-new-plugin
```

Use the prefixes `feature/`, `fix/`, `docs/`, `refactor/` and `test/`.

### Run the checks

```bash
bun run lint
bun run typecheck
bun run test
bun run check
```

`bun run check` includes the guards that matter for plugins: `check:ia` (every route has a place in the information architecture), `check:manage-capabilities` (management gates match the backend), `check:ai-exposure` (every procedure declares `meta.ai`), `check:api-stability` (released contract versions stay frozen), `check:dependency-direction` and `check:changesets`. After any contract change, run `bun run generate:api-snapshots` and commit the result.

### Write a changeset

Create a changeset in `.changeset/` for a change that affects a package's behavior: a bug fix (patch), a new feature or additive API (minor), a performance improvement (patch). You do not need one for documentation-only, test-only, CI or tooling changes.

```md
---
"@checkstack/myplugin-backend": minor
---

Add the item archive procedure.
```

From 1.0 a breaking change to a package is a major bump, listed under a `BREAKING CHANGES:` heading with one bullet per break and what to do instead. A breaking RPC contract change instead ships as a new contract version registered next to the old one, so the package bump is minor; see [API versioning](/checkstack/developer-guide/architecture/api-versioning/) and [Changesets](/checkstack/developer-guide/tooling/changesets/).

### Update the docs index

When you add, edit, delete or rename any page under `docs/src/content/docs/`, regenerate the index the AI assistant searches, commit it, and add a patch changeset for `@checkstack/ai-backend`:

```bash
bun run generate:docs-index
```

Also run `bun run check:docs-ui-paths`, which verifies that docs name real app paths and breadcrumbs.

Every `ts` and `tsx` block of the developer guide is typechecked against the workspace by `scripts/docs-snippets.test.ts`:

```bash
bun run test scripts/docs-snippets.test.ts
```

A name your block uses without declaring it is treated as the reader's own code, but an import from `@checkstack/*`, a call and an option must be real. Write `// ...` for the parts you leave out. A block that cannot compile on purpose carries the reason in its fence: `` ```ts fragment="shows the old shape" ``.

### Commit and push

Use conventional commits:

```bash
git commit -m "feat(myplugin): add item archive"
git commit -m "fix(catalog): resolve bug in entity service"
git commit -m "docs: update plugin architecture guide"
```

Prefixes are `feat`, `fix`, `docs`, `refactor`, `test` and `chore`. Then push and open a pull request on GitHub.

### Pull request guidelines

- **Title:** clear and descriptive.
- **Description:** explain what and why. For anything stateful, say where the state lives, whether a read returns the same answer on every pod, and whether it is duplicated anywhere.
- **Tests:** include results.
- **Screenshots:** for UI changes, in light and dark mode.
- **Breaking changes:** clearly marked.

After the pull request is open, you can preview it merged with other open PRs from the cockpit; see [Cockpit and PR preview](/checkstack/developer-guide/tooling/cockpit-pr-preview/).

## Plugin guidelines

### Backend plugins

- Use oRPC for the API: a contract in the `-common` package, a router in the backend built with `implementContract`.
- Use Drizzle for the database and Zod for validation. Do not use `pgSchema()`.
- Declare `access`, `instanceAccess` and `ai` on every procedure.
- Do not hard-code URLs or ports, and do not skip validation.
- A health check collector fails only on a transport failure, never on an application result.

### Frontend plugins

- Use `@checkstack/ui` components and the design tokens; no inline styles and no hard-coded colors.
- Give every route an `ia` placement and a `gate`, and use `resolveRoute` instead of hard-coded paths.
- Handle loading and error states, and keep the UI accessible.

### Common packages

- Export access rules, contracts, routes, schemas and shared types.
- Keep dependencies minimal. Never import a backend or frontend package.

## Architecture rules

### Dependency direction

Dependencies flow from the specific to the general: a domain plugin depends on the platform, never the reverse, and a `-common` package never depends on a `-backend` or `-frontend` package. `bun run check:dependency-direction` and the linter enforce this. See [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/) and the [dependency linter](/checkstack/developer-guide/tooling/dependency-linter/).

### Database isolation

Each plugin gets its own schema, and migrations are generated and append-only. See [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

### Versioned configs

Use versioned configs for extension point configuration, provide migrations for schema changes, and test them. See [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/).

## Getting help

- [Plugin system architecture](/checkstack/developer-guide/architecture/plugin-system/)
- [Packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)
- [Plugin distribution and packing](/checkstack/developer-guide/architecture/plugin-distribution/)
- [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/)
- GitHub Issues for bugs and feature requests, and GitHub Discussions for questions

All contributions go through code review. Reviewers check code quality, test coverage, documentation, architecture compliance and security. By contributing, you agree that your contributions are licensed under the same license as the project.
