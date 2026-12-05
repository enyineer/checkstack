# AGENTS.md

Instructions for AI coding agents (Codex, Cursor, Copilot, Gemini CLI, Claude Code and others) working on the Checkstack codebase.

> [!NOTE]
> This file is for **contributing to the code**. To **install or run** Checkstack, read
> [llms.txt](https://enyineer.github.io/checkstack/llms.txt) and the
> [installation guide](https://enyineer.github.io/checkstack/user-guide/installation/) instead.
> To **use** a running Checkstack instance from an agent over MCP, follow
> [Connect an AI client over MCP](https://enyineer.github.io/checkstack/user-guide/guides/connect-an-mcp-client/).

## Project overview

Checkstack is a self-hosted monitoring platform built as a Bun monorepo of plugins:

- `core/` - platform packages (backend host, frontend shell, auth, automation, AI, shared APIs, UI kit, tooling).
- `plugins/` - domain and integration plugins (`*-backend`, `*-frontend`, `*-common`).
- `docs/` - the Astro Starlight docs site; content lives in `docs/src/content/docs/`.

Stack: Bun, Hono, Drizzle ORM + PostgreSQL, React + Vite + Tailwind, Zod, oRPC, BullMQ (Redis).

## Commands

Run these from the repo root:

```bash
bun install                            # install dependencies
docker compose -f docker-compose-dev.yml up -d   # Postgres + Redis for local dev
bun run dev                            # developer cockpit (press 1 to start the dev instance)
bun run lint                           # must pass before you finish
bun run typecheck                      # must pass before you finish
bun run test                           # unit tests; NEVER run bare `bun test`
bun run test path/to/file.test.ts      # a single file, through the safe harness
bun run create                         # scaffold a new plugin package
```

## Rules

The full rules live in [`.claude/rules/`](.claude/rules/). They apply to every agent, not only Claude Code. Read the ones that match what you are changing:

| Rule | Read it when you... |
|------|---------------------|
| [`code-style-guide.md`](.claude/rules/code-style-guide.md) | write any code (no explicit `any`, zod for validation, object args, opaque card surfaces, query invalidation) |
| [`testing.md`](.claude/rules/testing.md) | write or run tests (TDD, `bun run test` only) |
| [`dependencies.md`](.claude/rules/dependencies.md) | add a `@checkstack/*` import (dependencies flow specific to general; use extension points) |
| [`typecheck.md`](.claude/rules/typecheck.md) | add/remove a workspace dependency or package (`bun run typecheck:references:generate`) |
| [`migrations.md`](.claude/rules/migrations.md) | touch a Drizzle schema (migrations are append-only, always `generate`) |
| [`rlac.md`](.claude/rules/rlac.md) | add or change a write procedure, management route or resource picker |
| [`state-and-scale.md`](.claude/rules/state-and-scale.md) | add state (N pods share one database; no pod-local source of truth) |
| [`optimization.md`](.claude/rules/optimization.md) | speed up a read path (fix the query first, then the shared cache) |
| [`performance.md`](.claude/rules/performance.md) | add animations, blurs or per-row slot fillers (`usePerformance`, `isLowPower`) |
| [`healthcheck-collectors.md`](.claude/rules/healthcheck-collectors.md) | write a health-check collector (only transport failures set `error`) |
| [`ai-parity.md`](.claude/rules/ai-parity.md) | add or change a UI surface (agents must be able to discover, understand, propose and edit it over chat and MCP) |
| [`architecture.md`](.claude/rules/architecture.md) | change a public API, contract or package (update docs in the same PR) |
| [`docs-style.md`](.claude/rules/docs-style.md) | write docs (frontmatter, sentence case, no em-dashes) |
| [`docs-index.md`](.claude/rules/docs-index.md) | edit anything under `docs/src/content/docs/` (`bun run generate:docs-index`) |
| [`changesets.md`](.claude/rules/changesets.md) | change package behavior (add a changeset; BETA means minor, never major) |
| [`pr-preview.md`](.claude/rules/pr-preview.md) | want to preview PRs together (`bun run preview:prs --prs <numbers>`) |

## Before you finish

1. `bun run lint` and `bun run typecheck` pass.
2. New or changed behavior has tests, and `bun run test` passes.
3. Docs under `docs/src/content/docs/` are updated for any public surface change, and the docs index is regenerated.
4. A changeset is added for any package behavior change.
5. Any new or changed UI surface is usable by AI agents too (discoverable, understandable, proposable, editable).
