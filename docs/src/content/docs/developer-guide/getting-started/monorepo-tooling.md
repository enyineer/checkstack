---
title: "Monorepo tooling"
description: "Shared TypeScript configs, lint setup, scaffold commands, and other scripts that keep Checkstack's workspace packages consistent."
---

Checkstack uses a set of shared configurations and scripts to maintain consistency and reduce boilerplate across all packages and plugins.

## 1. Shared TypeScript Configurations

Instead of defining full TypeScript configurations in every package, we use `@checkstack/tsconfig`, which exports specialized base configurations.

### Available Configurations

| Config | Path | Usage |
|--------|------|-------|
| **Base** | `@checkstack/tsconfig/base.json` | Common settings for all packages |
| **Backend** | `@checkstack/tsconfig/backend.json` | For backend plugins and core (includes Bun types) |
| **Frontend** | `@checkstack/tsconfig/frontend.json` | For React-based frontend plugins (React, Vite) |
| **Common** | `@checkstack/tsconfig/common.json` | For platform-agnostic common packages |

### Usage

In your package's `tsconfig.json`, simply extend the appropriate configuration:

```json
{
  "extends": "@checkstack/tsconfig/backend.json",
  "include": ["src"]
}
```

## 2. Shared scripts

Every package declares the same standard scripts. `bun run create` writes them for you, and the root `bun run typecheck` and `bun run lint` run them across the whole workspace:

- `typecheck`: Runs `tsgo -b` using the shared configuration (the root `bun run typecheck` builds the whole project-reference graph). The graph also holds the root `scripts/` folder (CI guards, generators and repo-wide tests) through `scripts/tsconfig.json`, a leaf project that imports workspace source by relative path.
- `lint`: Runs our standard code linting suite.
- `lint:code`: Runs ESLint with predefined rules and strict error reporting.

The published `checkstack-scripts` bin carries `plugin-build`, `plugin-pack`, `doctor` and `compat`, which work from any installed plugin workspace. Monorepo tooling such as `create` runs through root `package.json` scripts and is not part of the published bin.

## 3. Creating a New Package

Scaffold a whole plugin (common + backend + frontend) or a single package:

```bash
# Interactive
bun run create

# Non-interactive
bun run create widget --kind full --location plugins --yes
```

Flags: `--kind full|backend|frontend|common|backend-api|node|react` (default `full`), `--with-backend-api` (also scaffold `<name>-backend-api`, the contract other plugins' backends depend on), `--location plugins|core` (default `plugins`), `--description <text>`, `--yes` (never prompt; a name is required).

The command:

1. Writes the packages into `plugins/` or `core/`. The backend lists only the sibling packages that exist in `checkstack.bundle`.
2. Writes ONE root changeset in `.changeset/` for the packages it created.
3. Refreshes the TypeScript project references.

Then run `bun install`, `bun run typecheck` and `bun run lint`.

### Package Location Guidelines

| Location | Use For |
|----------|---------|
| `core/` | Core platform components that are essential and non-replaceable |
| `plugins/` | Replaceable providers that can be swapped (auth providers, queue backends) |

See [Packages vs Plugins Architecture](/checkstack/developer-guide/architecture/packages-vs-plugins/) for detailed decision criteria.

### Manual setup

If you create a package by hand:

1. Create a `package.json` and `tsconfig.json` that extend `@checkstack/tsconfig`.
2. Run `bun run typecheck:references:generate` so the new package joins the typecheck graph.
3. Run `bun install` to link the new dependencies.

This ensures your new package immediately follows all Checkstack architecture and code style rules.
