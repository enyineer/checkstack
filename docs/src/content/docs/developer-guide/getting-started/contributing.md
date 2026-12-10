---
title: "Contributing to Checkstack"
description: "Thank you for your interest in contributing to Checkstack! This guide will help you get started with contributing plugins or code to the project."
---

Thank you for your interest in contributing to Checkstack! This guide will help you get started with contributing plugins or code to the project.

## Table of Contents

- [Getting Started](#getting-started)
- [Development Setup](#development-setup)
- [Creating a Plugin](#creating-a-plugin)
- [Code Style](#code-style)
- [Testing](#testing)
- [Submitting Changes](#submitting-changes)
- [Plugin Guidelines](#plugin-guidelines)

## Getting Started

### Prerequisites

- **Bun** v1.0 or higher
- **PostgreSQL** 14 or higher
- **Node.js** 20+ (for some tooling)
- **Git**

### Fork and Clone

```bash
# Fork the repository on GitHub
# Then clone your fork
git clone https://github.com/YOUR_USERNAME/checkstack.git
cd checkstack
```

### Install Dependencies

```bash
bun install
```

### Synchronize Configurations

Ensure your project follows the shared standards for TypeScript and package scripts:

```bash
bun run core/scripts/src/sync.ts
```

See [Monorepo tooling](/checkstack/developer-guide/getting-started/monorepo-tooling/) for what it changes.

### Set Up Database

```bash
# Create a PostgreSQL database
createdb checkstack_dev

# Set environment variables
cp .env.example .env
# Edit .env and set DATABASE_URL
```

### Run Development Server

```bash
# Start the developer cockpit (dev deps, backend and frontend)
bun run dev
```

`bun run dev` opens the developer cockpit. Press `1` to start the dev instance, or `2` for PR preview (see [Cockpit and PR preview](/checkstack/developer-guide/tooling/cockpit-pr-preview/)). To run the dev instance without the cockpit, use `bun run dev:plain`.

The application will be available at:
- Frontend: http://localhost:5173
- Backend: http://localhost:3000

## Development Setup

### Project Structure

```text
checkstack/
├── core/          # Core packages
│   ├── backend/      # Backend core
│   ├── frontend/     # Frontend core
│   ├── backend-api/  # Backend plugin API
│   ├── frontend-api/ # Frontend plugin API
│   ├── common/       # Shared types
│   ├── ui/           # UI components
│   ├── tsconfig/     # Shared TypeScript configurations
│   └── scripts/      # Shared monorepo scripts
│
├── plugins/          # Plugin packages
│   ├── catalog-backend/
│   ├── catalog-frontend/
│   ├── catalog-common/
│   └── ...
│
├── docs/             # Documentation
└── scripts/          # Build and utility scripts
```

### Available Scripts

```bash
# Development
bun run dev              # Developer cockpit (dev instance + PR preview)
bun run dev:plain        # Dev deps + backend + frontend, no cockpit
bun run --filter '@checkstack/backend' dev     # Backend only
bun run --filter '@checkstack/frontend' dev    # Frontend only

# Testing (always through the harness, never bare `bun test`)
bun run test                      # Run the unit suite
bun run test path/to/file.test.ts # A single file or name pattern

# Scaffolding and tooling (core/scripts)
bun run create           # Scaffold a new package or plugin
bun run core/scripts/src/sync.ts   # Synchronize project configurations
bun run lint             # ESLint, including the architecture and Porcelain rules
bun run deps:check       # Verify unified external deps share one range
                         # (syncpack; CI runs this as the "Deps" check)
bun run deps:fix         # Auto-align mismatched ranges, then `bun install`
bun run typecheck        # TypeScript type checking — single `tsgo -b`
                         # across the whole repo via project references.
                         # Cold ~12s, warm/incremental ~0.3s.

# Typecheck maintenance (rarely needed; see "TypeScript setup" below)
bun run typecheck:references:generate  # Refresh references after editing
                                       # workspace deps in package.json
bun run typecheck:references:check     # Dry-run; CI runs this to detect drift
bun run typecheck:clean                # Wipe `.tsbuild/` + tsbuildinfo

# Repository guards (CI runs these; see "Submitting changes")
bun run check:ia                    # every route has an IA placement
bun run check:manage-capabilities   # management gates match the backend
bun run check:docs-ui-paths         # docs name real app paths and breadcrumbs
bun run generate:docs-index         # regenerate the AI docs index after a docs edit

# Database: each backend package owns its migrations
bun run --filter '@checkstack/<pkg>-backend' generate
```

Migrations are append-only and applied automatically on startup. See [Drizzle schema isolation](/checkstack/developer-guide/backend/drizzle-schema/).

## Creating a Plugin

### 1. Choose Plugin Type

Decide what type of plugin you're creating:
- **Backend**: REST APIs, business logic, database
- **Frontend**: UI components, pages, routing
- **Common**: Shared types, access rules, constants

Most plugins will have all three.

### 2. Create Plugin Structure

```bash
# Create directories
mkdir -p plugins/myplugin-backend/src
mkdir -p plugins/myplugin-frontend/src
mkdir -p plugins/myplugin-common/src
```

### 3. Initialize Packages

Prefer `bun run create`, which scaffolds the packages and refreshes the TypeScript references. If you create `package.json` files by hand, run the sync tool and the references generator:

```bash
bun run core/scripts/src/sync.ts
bun run typecheck:references:generate
```

See:
- [Backend Plugin Guide](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugin Guide](/checkstack/developer-guide/frontend/plugins/)
- [Common Plugin Guidelines](/checkstack/developer-guide/common/plugins/)
- [Monorepo tooling](/checkstack/developer-guide/getting-started/monorepo-tooling/)

### 4. Implement Plugin

Follow the guides above to implement your plugin.

### 5. Test Your Plugin

Write tests for your plugin:

```bash
# Unit tests
bun run test plugins/myplugin-backend

# Integration lane (needs Postgres and Redis; files named *.it.test.ts)
CHECKSTACK_IT=1 bun test plugins/myplugin-backend/src/foo.it.test.ts
```

### 6. Document Your Plugin

Create a README in your plugin directory:

```markdown
# My Plugin

## Description

What does this plugin do?

## Configuration

How to configure this plugin.

## Usage

How to use this plugin.

## API

API endpoints or components provided.
```

## Code Style

### TypeScript

- Use **TypeScript** for all code
- Extend shared configurations from `@checkstack/tsconfig`
- Enable **strict mode**
- Avoid `any` types (use `unknown` if needed)
- Use **type inference** where possible

#### TypeScript setup (project references + tsgo)

Typechecking uses [`tsgo`](https://www.npmjs.com/package/@typescript/native-preview)
(the TypeScript 7 native port, in preview) with **project references**
between every workspace package. A single `bun run typecheck` from the
repo root walks the dependency graph: cold ~12s, warm/incremental
~0.3s.

The references graph is generated from `package.json` deps - you don't
hand-edit `references` arrays. Helper scripts:

| Script | When to run |
|---|---|
| `bun run typecheck` | Always. The default. Runs `:references:check` first (~150ms) then `tsgo -b`. Reads cached `.tsbuild/` for incremental work. |
| `bun run typecheck:references:generate` | After **adding or removing a `@checkstack/*` workspace dep** in any `package.json`, **adding a new package** to the workspace, or **removing a package**. `bun run create` runs this for you when scaffolding a new package. If you forget, the next `bun run typecheck` will tell you. |
| `bun run typecheck:references:check` | Dry-run; runs automatically as part of `typecheck`. Run standalone if you just want the validation without the actual typecheck. |
| `bun run typecheck:clean` | Almost never. Wipes `.tsbuild/` and `tsconfig.tsbuildinfo` files. Useful when diagnosing a stale cache, after major dep upgrades, or when switching between branches with very different type graphs. **Don't run this routinely** - it forces a 12s cold rebuild on the next typecheck. |

`bun run typecheck` does **not** auto-run the generator (would mutate
tsconfig files without explicit intent) or the cleaner (would defeat
the warm cache). It does run `:references:check` so you find out about
stale references with a clear error message - not a cryptic tsgo
failure.

`.tsbuild/` and `tsconfig.tsbuildinfo` are gitignored. Bun runs source
TypeScript directly at runtime, so emitted `.d.ts` files exist purely
to satisfy the project-references contract.

### Naming Conventions

- **Files**: kebab-case (`my-service.ts`)
- **Classes**: PascalCase (`MyService`)
- **Functions**: camelCase (`myFunction`)
- **Constants**: UPPER_SNAKE_CASE (`MY_CONSTANT`)
- **Interfaces**: PascalCase (`MyInterface`)
- **Types**: PascalCase (`MyType`)

### Code Organization

```typescript
// 1. Imports (grouped)
import { z } from "zod";
import { createBackendPlugin } from "@checkstack/backend-api";

// 2. Types and interfaces
interface MyData {
  id: string;
  name: string;
}

// 3. Constants
const DEFAULT_TIMEOUT = 5000;

// 4. Implementation
export class MyService {
  // ...
}
```

### Comments

- Use JSDoc for public APIs
- Explain **why**, not **what**
- Keep comments up to date

```typescript
/**
 * Fetches items from the database.
 * @param filter - Optional filter criteria
 * @returns Array of items matching the filter
 */
async getItems(filter?: ItemFilter): Promise<Item[]> {
  // Use a transaction to ensure consistency
  return await db.transaction(async (tx) => {
    // ...
  });
}
```

## Testing

### Unit Tests

Test individual functions and classes:

```typescript
import { describe, expect, test } from "bun:test";
import { MyService } from "./my-service";

describe("MyService", () => {
  test("creates item", async () => {
    const service = new MyService(mockDb);
    const item = await service.createItem({ name: "Test" });
    expect(item.name).toBe("Test");
  });
});
```

### Integration Tests

Test plugin integration with the core:

```typescript
import { describe, expect, test } from "bun:test";
import plugin from "./index";

describe("MyPlugin Integration", () => {
  test("registers correctly", () => {
    expect(plugin.pluginId).toBe("myplugin");
    expect(plugin.register).toBeFunction();
  });
});
```

### E2E Tests (Frontend)

Use Playwright for end-to-end tests:

```typescript
import { test, expect } from "@playwright/test";

test("user can create item", async ({ page }) => {
  await page.goto("/items");
  await page.click("text=Create Item");
  await page.fill("#name", "New Item");
  await page.click("text=Save");
  await expect(page.locator("text=New Item")).toBeVisible();
});
```

### Test Coverage

Aim for:
- **80%+ coverage** for business logic
- **100% coverage** for critical paths
- Test **error cases** and edge cases

## Submitting Changes

### 1. Create a Branch

```bash
git checkout -b feature/my-new-plugin
```

Use prefixes:
- `feature/` - New features
- `fix/` - Bug fixes
- `docs/` - Documentation
- `refactor/` - Code refactoring
- `test/` - Test additions

### 2. Make Changes

- Follow code style guidelines
- Write tests
- Update documentation
- Run standardized linters
- Ensure configurations are synchronized

```bash
bun run core/scripts/src/sync.ts
bun run lint
bun run typecheck
bun run test
```

For a UI or route change also run the guards that apply: `bun run check:ia`, `bun run check:manage-capabilities` and `bun run check:docs-ui-paths`. After editing any page under `docs/src/content/docs/`, run `bun run generate:docs-index` and add a patch changeset for `@checkstack/ai-backend`.

### 3. Commit Changes

Use conventional commits:

```bash
git commit -m "feat(myplugin): add new feature"
git commit -m "fix(catalog): resolve bug in entity service"
git commit -m "docs: update plugin architecture guide"
```

Prefixes:
- `feat` - New feature
- `fix` - Bug fix
- `docs` - Documentation
- `refactor` - Code refactoring
- `test` - Tests
- `chore` - Maintenance

### 4. Push and Create PR

```bash
git push origin feature/my-new-plugin
```

Then create a Pull Request on GitHub.

### PR Guidelines

- **Title**: Clear and descriptive
- **Description**: Explain what and why
- **Tests**: Include test results
- **Screenshots**: For UI changes
- **Breaking Changes**: Clearly marked

Example PR description:

```markdown
## Description

Adds a new HTTP health check plugin that supports custom headers and retry logic.

## Changes

- Created `healthcheck-http-backend` plugin
- Added support for custom headers
- Implemented retry logic with exponential backoff
- Added comprehensive tests

## Testing

- [x] Unit tests pass
- [x] Integration tests pass
- [x] Manual testing completed

## Screenshots

Attach before and after screenshots in light and dark mode.

## Breaking Changes

None
```

## Plugin Guidelines

### Backend Plugins

- ✅ Use Hono for routing
- ✅ Use Drizzle for database
- ✅ Use Zod for validation
- ✅ Implement access checks
- ✅ Write comprehensive tests
- ✅ Document all endpoints
- ❌ Don't use `pgSchema()` in Drizzle
- ❌ Don't hardcode URLs or ports
- ❌ Don't skip validation

### Frontend Plugins

- ✅ Use React hooks
- ✅ Use `@checkstack/ui` components and Porcelain tokens (no gradients, glow or hard-coded colours)
- ✅ Implement access checks
- ✅ Handle loading states
- ✅ Handle error states
- ✅ Use TypeScript
- ❌ Don't use inline styles
- ❌ Don't hardcode API URLs or app paths (use `resolveRoute`)
- ❌ Don't skip accessibility

### Common Plugins

- ✅ Export access rules
- ✅ Export shared types
- ✅ Use Zod for schemas
- ✅ Keep dependencies minimal
- ❌ Don't import backend packages
- ❌ Don't import frontend packages
- ❌ Don't include runtime-specific code

### Documentation

- ✅ Document all public APIs
- ✅ Include usage examples
- ✅ Explain configuration options
- ✅ Document breaking changes
- ❌ Don't assume prior knowledge
- ❌ Don't skip edge cases

## Architecture Rules

### Dependency Rules

These are **automatically enforced** by the linter:

- Common plugins → Common only
- Frontend plugins → Frontend or Common
- Backend plugins → Backend or Common

See [Dependency Architecture Linter](/checkstack/developer-guide/tooling/dependency-linter/) and [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/) for details.

### Database Isolation

- Each plugin gets its own schema
- Don't use `pgSchema()` in table definitions
- Migrations are automatic

See [Drizzle Schema Isolation](/checkstack/developer-guide/backend/drizzle-schema/) for details.

### Versioned Configs

- Use versioned configs for extension points
- Provide migrations for schema changes
- Test migrations thoroughly

See [Versioned Data System](/checkstack/developer-guide/backend/versioned-configs/) for details.

## Getting Help

### Documentation

- [Plugin Architecture](/checkstack/developer-guide/architecture/plugin-system/)
- [Monorepo Tooling](/checkstack/developer-guide/getting-started/monorepo-tooling/)
- [Backend Plugins](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugins](/checkstack/developer-guide/frontend/plugins/)
- [Extension Points](/checkstack/developer-guide/frontend/extension-points/)
- [Versioned Configs](/checkstack/developer-guide/backend/versioned-configs/)

### Community

- **GitHub Issues**: Report bugs or request features
- **GitHub Discussions**: Ask questions or share ideas
- **Pull Requests**: Submit code contributions

### Code Review

All contributions go through code review. Reviewers will check:
- Code quality and style
- Test coverage
- Documentation
- Architecture compliance
- Security considerations

Be responsive to feedback and iterate on your PR.

## License

By contributing to Checkstack, you agree that your contributions will be licensed under the same license as the project.

## Thank You!

Thank you for contributing to Checkstack! Your contributions help make this project better for everyone.
